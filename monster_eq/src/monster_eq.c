/*
 * Monster EQ: the audio filter, a LADSPA plugin that ALSA loads into the player.
 * One instance per channel. The gains come from STATE_FILE, which the Volumio plugin
 * rewrites (atomically, with a rename) whenever a slider moves: the sound follows
 * without restarting the music. No file, or a file that makes no sense: flat.
 *
 * STATE_FILE holds integers only, so no locale can change how they are read:
 *   MEQ1 <enabled 0|1> <preamp, dB*100> <bands> then per band <Hz> <dB*100> <Q*1000>
 *
 * SPDX-License-Identifier: MIT
 */
#include <fcntl.h>
#include <math.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <unistd.h>
#include "ladspa.h"

#ifndef STATE_FILE
#define STATE_FILE "/dev/shm/monster_eq.state"
#endif
#define MAX_BANDS 31
#define STEP 32          /* samples between two coefficient updates during a ramp */
#define RAMP_S 0.05      /* a change is spread over 50 ms, so it does not click */
#define POLL_S 0.04      /* how often the state file is looked at */

typedef struct { double gain, from, to, freq, q; double b0, b1, b2, a1, a2, s1, s2; } Band;

typedef struct {
  double rate;
  const LADSPA_Data *in;
  LADSPA_Data *out;
  Band band[MAX_BANDS];
  int bands;
  double pre, pre_from, pre_to, pre_lin;   /* dB, dB, dB, linear */
  long ramp_len, ramp_left;
  long poll_every, poll_left;
  int fresh;                                /* nothing played yet: take the state with no ramp */
  struct stat seen;
  int have_seen;
} Eq;

static void coefficients(Eq *e, Band *b)
{
  double nyq = e->rate / 2 * 0.98, f = b->freq > nyq ? nyq : b->freq;
  double A = pow(10, b->gain / 40), w = 2 * M_PI * f / e->rate;
  double al = sin(w) / (2 * b->q), a0 = 1 + al / A;
  b->b0 = (1 + al * A) / a0;
  b->b1 = b->a1 = -2 * cos(w) / a0;
  b->b2 = (1 - al * A) / a0;
  b->a2 = (1 - al / A) / a0;
}

static void set_position(Eq *e, double p)  /* p: 0 = where the ramp began, 1 = target */
{
  int i;
  e->pre = e->pre_from + (e->pre_to - e->pre_from) * p;
  e->pre_lin = e->pre == 0 ? 1 : pow(10, e->pre / 20);
  for (i = 0; i < e->bands; i++) {
    Band *b = &e->band[i];
    b->gain = p >= 1 ? b->to : b->from + (b->to - b->from) * p;
    if (b->gain == 0) b->s1 = b->s2 = 0; else coefficients(e, b);
  }
}

static int next_int(const char **p, long lo, long hi, long *v)
{
  const char *s = *p;
  long n = 0;
  int neg = 0, digits = 0;
  while (*s == ' ' || *s == '\n') s++;
  if (*s == '-') { neg = 1; s++; }
  while (*s >= '0' && *s <= '9' && digits < 9) { n = n * 10 + (*s++ - '0'); digits++; }
  if (!digits || (*s && *s != ' ' && *s != '\n')) return 0;
  if (neg) n = -n;
  if (n < lo || n > hi) return 0;
  *p = s;
  *v = n;
  return 1;
}

static int same_file(const struct stat *a, const struct stat *b)
{
  return a->st_ino == b->st_ino && a->st_size == b->st_size
    && a->st_mtim.tv_sec == b->st_mtim.tv_sec && a->st_mtim.tv_nsec == b->st_mtim.tv_nsec;
}

static void look_at_state(Eq *e)
{
  char text[2048];
  const char *p = text;
  struct stat st;
  long on = 0, pre = 0, n = 0, f[MAX_BANDS], g[MAX_BANDS], q[MAX_BANDS], i;
  ssize_t len;
  int fd;

  if (stat(STATE_FILE, &st) != 0) {
    if (!e->have_seen) return;
    e->have_seen = 0;                       /* the plugin was stopped: go back to flat */
  } else {
    if (e->have_seen && same_file(&st, &e->seen)) return;
    fd = open(STATE_FILE, O_RDONLY | O_CLOEXEC | O_NONBLOCK | O_NOFOLLOW);
    if (fd < 0) return;
    len = read(fd, text, sizeof text - 1);
    close(fd);
    e->seen = st;
    e->have_seen = 1;
    if (len < 5 || memcmp(text, "MEQ1 ", 5) != 0) return;
    text[len] = 0;
    p += 5;
    if (!next_int(&p, 0, 1, &on) || !next_int(&p, -6000, 0, &pre) || !next_int(&p, 1, MAX_BANDS, &n)) return;
    for (i = 0; i < n; i++)
      if (!next_int(&p, 10, 96000, &f[i]) || !next_int(&p, -2400, 2400, &g[i]) || !next_int(&p, 100, 20000, &q[i])) return;
  }

  if (n > e->bands) e->bands = (int)n;
  e->pre_from = e->pre;
  e->pre_to = on ? pre / 100.0 : 0;
  for (i = 0; i < e->bands; i++) {
    Band *b = &e->band[i];
    b->from = b->gain;
    b->to = on && i < n ? g[i] / 100.0 : 0;
    if (i < n) { b->freq = f[i]; b->q = q[i] / 1000.0; }
  }
  e->ramp_left = e->fresh ? 0 : e->ramp_len;
  if (e->fresh) set_position(e, 1);
}

static LADSPA_Handle instantiate(const LADSPA_Descriptor *d, unsigned long rate)
{
  Eq *e = calloc(1, sizeof *e);
  (void)d;
  if (!e || rate == 0) { free(e); return NULL; }
  e->rate = rate;
  e->ramp_len = (long)(rate * RAMP_S);
  e->poll_every = (long)(rate * POLL_S);
  e->pre_lin = 1;
  return e;
}

static void connect_port(LADSPA_Handle h, unsigned long port, LADSPA_Data *data)
{
  if (port == 0) ((Eq *)h)->in = data; else ((Eq *)h)->out = data;
}

static void activate(LADSPA_Handle h)
{
  Eq *e = h;
  int i;
  for (i = 0; i < MAX_BANDS; i++) e->band[i].s1 = e->band[i].s2 = 0;
  if (e->ramp_left) { e->ramp_left = 0; set_position(e, 1); }
  e->poll_left = 0;
  e->fresh = 1;
}

static void process(Eq *e, const LADSPA_Data *in, LADSPA_Data *out, unsigned long n)
{
  double x[STEP];
  unsigned long i;
  int k, idle = e->pre == 0;
  for (k = 0; k < e->bands && idle; k++) idle = e->band[k].gain == 0;
  if (idle) {                               /* flat or off: the samples pass untouched */
    if (in != out) memmove(out, in, n * sizeof *out);
    return;
  }
  for (i = 0; i < n; i++) x[i] = in[i] * e->pre_lin;
  for (k = 0; k < e->bands; k++) {
    Band *b = &e->band[k];
    double s1 = b->s1, s2 = b->s2;
    if (b->gain == 0) continue;
    for (i = 0; i < n; i++) {
      double v = x[i], y = b->b0 * v + s1;
      s1 = b->b1 * v - b->a1 * y + s2;
      s2 = b->b2 * v - b->a2 * y;
      x[i] = y;
    }
    b->s1 = fabs(s1) < 1e-25 ? 0 : s1;      /* no denormals in the silence between tracks */
    b->s2 = fabs(s2) < 1e-25 ? 0 : s2;
  }
  for (i = 0; i < n; i++) out[i] = (LADSPA_Data)(x[i] > 1 ? 1 : x[i] < -1 ? -1 : x[i]);
}

static void run(LADSPA_Handle h, unsigned long count)
{
  Eq *e = h;
  unsigned long done = 0;
  while (done < count) {
    unsigned long n = count - done;
    if (e->poll_left <= 0) { look_at_state(e); e->poll_left = e->poll_every; }
    e->fresh = 0;
    if (n > STEP) n = STEP;
    if (e->ramp_left > 0) {
      e->ramp_left -= (long)n;
      if (e->ramp_left < 0) e->ramp_left = 0;
      set_position(e, 1 - (double)e->ramp_left / e->ramp_len);
    }
    process(e, e->in + done, e->out + done, n);
    e->poll_left -= (long)n;
    done += n;
  }
}

static void cleanup(LADSPA_Handle h) { free(h); }

static const LADSPA_PortDescriptor ports[] = { LADSPA_PORT_INPUT | LADSPA_PORT_AUDIO, LADSPA_PORT_OUTPUT | LADSPA_PORT_AUDIO };
static const char *const names[] = { "Input", "Output" };
static const LADSPA_PortRangeHint hints[2];

static const LADSPA_Descriptor descriptor = {
  .UniqueID = 4815,
  .Label = "monster_eq",
  .Properties = 0,
  .Name = "Monster EQ",
  .Maker = "ManuCW",
  .Copyright = "MIT",
  .PortCount = 2,
  .PortDescriptors = ports,
  .PortNames = names,
  .PortRangeHints = hints,
  .instantiate = instantiate,
  .connect_port = connect_port,
  .activate = activate,
  .run = run,
  .cleanup = cleanup,
};

__attribute__((visibility("default"))) const LADSPA_Descriptor *ladspa_descriptor(unsigned long index)
{
  return index == 0 ? &descriptor : NULL;
}
