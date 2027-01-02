'use strict';
// The settings page and config.toml.
//
// FIELDS says where each stored setting lives in config.toml and which values it may have.
// A few controls on the page (PAGE_ONLY) stand for one or two stored settings: switching a
// feature off stores "off" where the daemon expects it, and remembers what it was.

const number = (low, high) => value => {
    const n = parseInt(value, 10);
    return isNaN(n) ? undefined : Math.max(low, Math.min(high, n));
};
// Like number, but a fraction set by hand in config.toml is kept.
const seconds = (low, high) => value => {
    const n = parseFloat(value);
    return isNaN(n) ? undefined : Math.max(low, Math.min(high, n));
};
const zeroOr = check => value => (parseFloat(value) === 0 ? 0 : check(value));
const oneOf = (...allowed) => value => (allowed.indexOf(String(value)) === -1 ? undefined : String(value));
const yesNo = value => (String(value) === 'true' ? true : String(value) === 'false' ? false : undefined);
const text = value => (value === undefined || value === null ? undefined : String(value).trim());
const decimal = (low, high) => value => {
    const n = /^\s*[-+]?(\d+\.?\d*|\.\d+)\s*$/.test(value) ? parseFloat(value) : NaN;
    return n >= low && n <= high ? n : undefined;
};
const color = value => {
    const parts = String(value).split(',').map(part => part.trim());
    return parts.length === 3 && parts.every(part => /^\d{1,3}$/.test(part) && +part <= 255) ? parts.join(',') : undefined;
};
const time = value => {
    const match = /^\s*(\d{1,2}):(\d{2})\s*$/.exec(value);
    return match && +match[1] < 24 && +match[2] < 60 ? ('0' + match[1]).slice(-2) + ':' + match[2] : undefined;
};
const YEAR = 366 * 24 * 3600;

// id: [section, key, type, check]. check gives the value to store, or undefined for one it does not accept.
const FIELDS = {
    brightness: ['display', 'brightness', 'number', number(1, 100)],
    gamma: ['display', 'gamma', 'plain', value => { const n = decimal(1, 4)(value); return n === undefined ? n : String(n); }],
    display_on: ['display', 'display_on', 'boolean', yesNo],
    startup_delay_seconds: ['display', 'startup_delay_seconds', 'number', number(0, 3600)],
    rotation: ['display', 'rotation', 'plain', oneOf('0', '90', '180', '270')],
    hardware_mapping: ['display', 'hardware_mapping', 'string', oneOf('adafruit-hat-pwm', 'adafruit-hat', 'regular')],
    disable_hardware_pulsing: ['display', 'disable_hardware_pulsing', 'boolean', yesNo],
    limit_refresh_rate_hz: ['display', 'limit_refresh_rate_hz', 'number', number(0, 1000)],
    schedule_enabled: ['schedule', 'enabled', 'boolean', yesNo],
    schedule_on_time: ['schedule', 'on_time', 'string', time],
    schedule_off_time: ['schedule', 'off_time', 'string', time],
    volumio_artwork_enabled: ['volumio', 'artwork_enabled', 'boolean', yesNo],
    album_art_duration: ['overlays', 'album_art_duration', 'number', number(0, YEAR)],
    fallback_mode: ['fallback', 'mode', 'string', value => oneOf('single', 'selected', 'random_folder', 'screensaver', 'weather', 'mixed')(
        value === 'screensaver_brians_brain' ? 'screensaver' : value)],
    fallback_image_folder: ['fallback', 'image_folder', 'string', value => text(value) || undefined],
    fallback_selected_image: ['fallback', 'selected_image', 'string', value => (text(value) || '').split('/').pop()],
    fallback_rotate_seconds: ['fallback', 'rotate_seconds', 'number', number(0, YEAR)],
    rotation_photos: ['rotation', 'photos', 'boolean', yesNo],
    rotation_screensavers: ['rotation', 'screensavers', 'boolean', yesNo],
    rotation_weather: ['rotation', 'weather', 'boolean', yesNo],
    rotation_album_art: ['rotation', 'album_art', 'boolean', yesNo],
    rotation_slot_seconds: ['rotation', 'slot_seconds', 'number', number(5, YEAR)],
    rotation_order: ['rotation', 'order', 'string', oneOf('shuffle', 'sequential')],
    screensaver_engine: ['screensaver', 'engine', 'string', oneOf('brians_brain', 'langtons_ant', 'chaos_game', 'gray_scott',
        'lissajous', 'gravity_ballet', 'rain_on_glass', 'radar_garden', 'globe', 'random')],
    screensaver_palette: ['screensaver', 'palette', 'string', oneOf('cyan_amber', 'green_magenta', 'blue_red', 'white_violet', 'random')],
    screensaver_fps: ['screensaver', 'fps', 'number', number(2, 24)],
    screensaver_reset_seconds: ['screensaver', 'reset_seconds', 'number', number(0, YEAR)],
    weather_source: ['weather', 'source', 'string', oneOf('mock', 'open_meteo')],
    weather_latitude: ['weather', 'latitude', 'number', decimal(-90, 90)],
    weather_longitude: ['weather', 'longitude', 'number', decimal(-180, 180)],
    weather_location_label: ['weather', 'location_label', 'string', text],
    weather_units: ['weather', 'units', 'string', oneOf('imperial', 'metric')],
    weather_refresh_minutes: ['weather', 'refresh_minutes', 'number', number(5, 60)],
    weather_night_icon: ['weather', 'night_icon', 'string', oneOf('moon', 'weather')],
    weather_secondary_metric: ['weather', 'secondary_metric', 'string', oneOf('humidity', 'aqi', 'wind')],
    weather_fps: ['weather', 'fps', 'number', number(1, 10)],
    progress_bar: ['overlays', 'progress_bar', 'boolean', yesNo],
    progress_bar_height: ['overlays', 'progress_bar_height', 'number', number(0, 64)],
    progress_bar_foreground: ['overlays', 'progress_bar_foreground', 'rgb', color],
    progress_bar_background: ['overlays', 'progress_bar_background', 'rgb', value => (value === '' ? '' : color(value))],
    format_badge: ['overlays', 'format_badge', 'boolean', yesNo],
    format_font: ['overlays', 'format_font', 'string', value => text(value) || undefined],
    badge_duration: ['overlays', 'badge_duration', 'number', number(1, YEAR)],
    scroll_info: ['overlays', 'scroll_info', 'string', oneOf('off', 'webradio', 'radio', 'all')],
    scroll_after_art: ['overlays', 'scroll_after_art', 'boolean', yesNo],
    scroll_color: ['overlays', 'scroll_color', 'rgb', color],
    scroll_offset: ['overlays', 'scroll_offset', 'number', number(0, 56)],
    scroll_pause_seconds: ['overlays', 'scroll_pause_seconds', 'number', number(0, 3600)],
    scroll_speed: ['overlays', 'scroll_speed', 'string', oneOf('slow', 'medium', 'fast')],
    ambient_enabled: ['ambient', 'enabled', 'boolean', yesNo],
    ambient_size: ['ambient', 'size', 'string', oneOf('small', 'medium', 'large')],
    ambient_clock_hours: ['ambient', 'clock_hours', 'number', value => (oneOf('12', '24')(value) ? parseInt(value, 10) : undefined)],
    ambient_every_seconds: ['ambient', 'every_seconds', 'number', seconds(0, 86400)],
    ambient_clock_seconds: ['ambient', 'clock_seconds', 'number', zeroOr(seconds(5, 3600))],
    ambient_temperature_seconds: ['ambient', 'temperature_seconds', 'number', zeroOr(seconds(4, 3600))],
    ambient_fade_seconds: ['ambient', 'fade_seconds', 'number', seconds(0, 10)]
};

// A switch and a choice on the page, stored as one setting whose `off` value means switched off.
const SWITCHED = [
    {on: 'scroll_on', choice: 'scroll_what', stored: 'scroll_info', off: 'off', first: 'all'},
    {on: 'progress_on', choice: 'progress_size', stored: 'progress_bar_height', off: 0, first: 2}
];
const FIRST_ART_SECONDS = 20;

const plain = value => (value && value.value !== undefined ? value.value : value);

/** Everything the page shows. get(id) reads a stored setting; last_... ids are remembered choices. */
function toPage(get) {
    const page = {};
    Object.keys(FIELDS).forEach(id => { page[id] = get(id); });
    SWITCHED.forEach(s => {
        const now = FIELDS[s.stored][3](get(s.stored));
        const isOn = now !== undefined && now !== s.off;
        page[s.on] = isOn;
        page[s.choice] = isOn ? now : get('last_' + s.stored) || s.first;
    });
    const seconds = get('album_art_duration') || 0;
    page.music_show = String(get('volumio_artwork_enabled')) === 'false' ? 'idle' : seconds > 0 ? 'timed' : 'art';
    page.album_art_seconds = seconds > 0 ? seconds : get('last_album_art_duration') || FIRST_ART_SECONDS;
    if (!page.weather_latitude && !page.weather_longitude) page.weather_latitude = page.weather_longitude = '';
    return page;
}

/**
 * What a section's Save should store: {fields, remember, problems}.
 *
 * Only controls that were sent and were showing count. A value that is not accepted is left as it was
 * and named in `problems`.
 */
function fromPage(section, data, get) {
    const sent = {}, labels = {}, fields = {}, remember = {}, problems = [];
    section.content.forEach(item => {
        if (item.element === 'button' || !(item.id in data)) return;
        const condition = item.visibleIf;
        if (condition && String(plain(data[condition.field])) !== String(condition.value)) return;
        sent[item.id] = plain(data[item.id]);
        labels[item.id] = item.label;
    });
    const store = (id, value, from) => {
        const checked = FIELDS[id][3](value);
        if (checked === undefined) problems.push(labels[from || id]);
        else fields[id] = checked;
        return checked;
    };

    SWITCHED.forEach(s => {
        if (!(s.on in sent)) return;
        const now = get(s.stored);
        if (String(sent[s.on]) !== 'true') {
            if (now && now !== s.off) remember['last_' + s.stored] = now;
            fields[s.stored] = s.off;
        } else if (s.choice in sent) {
            const chosen = FIELDS[s.stored][3](sent[s.choice]);
            if (chosen === undefined || chosen === s.off) problems.push(labels[s.choice]);
            else fields[s.stored] = chosen;
        }
    });
    if ('progress_bar_height' in fields) fields.progress_bar = fields.progress_bar_height > 0;

    if ('music_show' in sent) {
        const seconds = get('album_art_duration');
        if (seconds > 0) remember.last_album_art_duration = seconds;
        if (sent.music_show === 'idle') {
            fields.volumio_artwork_enabled = false;
        } else if (sent.music_show === 'art') {
            fields.volumio_artwork_enabled = true;
            fields.album_art_duration = 0;
        } else {
            const wanted = number(1, YEAR)(sent.album_art_seconds);
            if (wanted === undefined) problems.push(labels.album_art_seconds);
            else {
                fields.volumio_artwork_enabled = true;
                fields.album_art_duration = remember.last_album_art_duration = wanted;
            }
        }
    }

    if ('weather_latitude' in sent) {
        const latitude = FIELDS.weather_latitude[3](sent.weather_latitude);
        const longitude = FIELDS.weather_longitude[3](sent.weather_longitude);
        if (latitude === undefined || longitude === undefined || (latitude === 0 && longitude === 0)) {
            problems.push('Latitude and Longitude (needed for live weather)');
        } else {
            fields.weather_latitude = latitude;
            fields.weather_longitude = longitude;
            fields.weather_source = 'open_meteo';
        }
        delete sent.weather_latitude;
        delete sent.weather_longitude;
    }

    Object.keys(sent).forEach(id => { if (FIELDS[id]) store(id, sent[id]); });
    if (fields.ambient_clock_seconds === 0 && fields.ambient_temperature_seconds === 0) {
        delete fields.ambient_clock_seconds;
        delete fields.ambient_temperature_seconds;
        problems.push('Clock: Time or Temperature (one has to stay longer than 0)');
    }
    // Direct wiring needs software timing. Set by hand otherwise, it stays.
    if (fields.hardware_mapping && fields.hardware_mapping !== get('hardware_mapping')) {
        fields.disable_hardware_pulsing = fields.hardware_mapping === 'regular';
    }
    return {fields, remember, problems};
}

const VALUE = '("(?:[^"\\\\]|\\\\.)*"|\'[^\']*\'|\\[[^\\]]*\\]|[^#\\n]*?)';

function sectionRange(content, section) {
    const start = new RegExp('^\\[' + section + '\\][ \\t]*(?:#.*)?$', 'm').exec(content);
    if (!start) return null;
    const from = start.index + start[0].length;
    const next = content.slice(from).search(/\n[ \t]*\[/);
    return [from, next === -1 ? content.length : from + next];
}

/** The text of a value in config.toml, or null. */
function tomlValue(content, section, key) {
    const range = sectionRange(content, section);
    const found = range && new RegExp('^[ \\t]*' + key + '[ \\t]*=[ \\t]*' + VALUE + '[ \\t]*(?:#.*)?$', 'm').exec(content.slice(range[0], range[1]));
    return found ? found[1].trim() : null;
}

/** content with one value changed; the rest of the file, comments included, stays as it is. */
function patchToml(content, section, key, value) {
    const range = sectionRange(content, section);
    if (!range) return content.replace(/\s*$/, '') + '\n\n[' + section + ']\n' + key + ' = ' + value + '\n';
    const body = content.slice(range[0], range[1]);
    const line = new RegExp('^([ \\t]*' + key + '[ \\t]*=[ \\t]*)' + VALUE + '([ \\t]*(?:#.*)?)$', 'm');
    const changed = line.test(body)
        ? body.replace(line, (all, before, old, after) => before + value + after)
        : body.replace(/\s*$/, '') + '\n' + key + ' = ' + value + '\n';
    return content.slice(0, range[0]) + changed + content.slice(range[1]);
}

function fromToml(raw, type) {
    if (type === 'boolean') return raw === 'true';
    if (type === 'number') return parseFloat(raw);
    if (type === 'rgb') return raw.replace(/[[\]\s]/g, '');
    if (/^".*"$/.test(raw)) return raw.slice(1, -1).replace(/\\(["\\])/g, '$1');
    return raw.replace(/^'(.*)'$/, '$1');
}

function toToml(value, type) {
    if (type === 'rgb') return '[' + String(value).split(',').filter(part => part).join(', ') + ']';
    if (type === 'string') return '"' + String(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
    return String(value);
}

/** Stored settings found in config.toml, by id. Values the plugin does not know are left out. */
function readToml(content) {
    const found = {};
    Object.keys(FIELDS).forEach(id => {
        const [section, key, type, check] = FIELDS[id];
        const raw = tomlValue(content, section, key);
        const value = raw === null ? undefined : check(fromToml(raw, type));
        if (value !== undefined) found[id] = value;
    });
    return found;
}

function writeToml(content, fields) {
    return Object.keys(fields).reduce((result, id) => {
        const [section, key, type] = FIELDS[id];
        return patchToml(result, section, key, toToml(fields[id], type));
    }, content);
}

module.exports = {FIELDS, fromPage, patchToml, plain, readToml, toPage, tomlValue, writeToml};
