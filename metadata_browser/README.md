# Metadata Browser

A Volumio `music_service` plugin that adds a **Metadata Browser** entry to Browse.
It lets you browse the local library by tags Volumio's own views leave out:

- Composers, conductors, performers, ensembles, works
- Genres and moods
- Years (grouped by decade when there are many)
- Labels (the "publisher" tag)
- Grouping and album artist
- Recently added albums (by file modification time)

Each tag opens a list of its values, each value opens the albums that carry it,
and each album opens its tracks. Long lists split into A–Z pages. Sorting can
ignore a leading "The", "A" or "An". Search also matches tag values.

Only tags that MPD reads and that have at least one value are shown, so the
root page adapts to your library.

## How it works

The plugin talks to Volumio's MPD on `127.0.0.1:6600` (one short connection per
command) and plays through MPD, so pause, stop and seek need no plugin code.
It does not change MPD's configuration or touch your files.

If a tag you expect is missing, MPD is not reading it. Volumio's MPD
configuration decides which tags are indexed; the plugin only shows what
`tagtypes` reports.

## Settings

Name shown in Browse, article handling, how many days count as "recent", and a
switch per tag.

## Develop

```sh
npm test                                   # unit tests against a fake MPD
npx --package=@volumio/plugin-sdk volumio-plugin check .
npx --package=@volumio/plugin-sdk volumio-plugin deploy <device-ip> .
npx --package=@volumio/plugin-sdk volumio-plugin logs <device-ip>
```

## Known limits

- Album art in album lists is looked up by artist and album name; track pages
  use the album's folder.
- "Recently added" uses file modification time, because MPD 0.23 (Debian
  Bookworm) has no `added-since` filter.
- Lists are capped at 2000 items.
- English strings only.
