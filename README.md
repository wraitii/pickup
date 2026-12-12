# Pickup

[Play Pickup](https://wraitii.github.io/pickup/)

A browser DAW for jamming with an AI "band" on [Strudel](https://strudel.cc) code.
The song is a set of clip files (`<section>/<variant>.js`) placed on a timeline
(`song.json`). The band reads and edits those files, and it can play or listen
to what it made.

```sh
npm install
npm run dev
```

`npm run build` type-checks and builds a static site into `dist/` (relative
paths, so it works from any subfolder). Pushing to `main` deploys it to GitHub
Pages via `.github/workflows/pages.yml`. In the repo settings, set Pages'
source to "GitHub Actions".

Songs are kept in this browser's library (**songs** in the top bar). From there
you can open a song, start a new one, or export and import `.pickup.json` files.
Use **export WAV** in Songs to download the current full timeline as stereo 44.1 kHz / 16-bit audio, respecting mute/solo and including a one-second effects tail. Rendering runs locally in your browser.

A JSON export includes the song's clip files and any mic takes it plays
(`rec_*`). Built-in sounds are referenced by name and load from GitHub, so
they aren't included in the file.

## Band models

Pick a provider in the top bar's settings. OpenRouter shows the API key, model and reasoning options; Local shows relay setup instructions.

- **OpenRouter models:** add your OpenRouter API key in settings. The page then
  calls the model directly.
- **Local:** for driving the band with a subscription (e.g. Claude Code)
  instead of API credits. No API key. Each band turn goes to a relay on your machine, and an
  outside driver (for example Claude Code in a terminal) plays the band.

### Listening to the music

Use `listen_audio` to judge timing, tone and musical feel. It renders a stereo
44.1 kHz WAV offline without starting playback. Pick a clip, the song or a
timeline range. The preview starts at the beginning of that target and covers
up to 30 seconds in whole bars, plus a one-second effects tail. For a later
passage, request its bar range directly.

Local drivers and MiMo V2.6 Pro on OpenRouter get this tool. Like `listen`,
it includes all tracks regardless of mute/solo. MiMo receives the audio,
including any mic takes played in that passage, via OpenRouter on the next
request only. Pickup keeps the WAV out of saved chat history. Other models
can still use `listen` for levels and a spectrogram.

## Local usage

1. Start the relay and keep it running (Node 18+, no dependencies):

   ```sh
   node scripts/band.mjs serve            # listens on http://localhost:7878
   ```

   This also works from the hosted page. Some browsers ask for permission
   before an https page can reach `http://localhost`, and some block it
   (Safari does). If yours blocks it, run `npm run dev` and use that instead.

   Set `PICKUP_BAND_PORT` to use another port. The app itself expects port 7878
   (`LOCAL_RELAY` in `src/agent/local.ts`).

2. In the app, pick **Local** as the provider in settings and send a message.

3. Drive the band from a terminal:

   ```sh
   node scripts/band.mjs wait                 # block until the user sends a message; print it
   node scripts/band.mjs system               # print the band's system prompt
   node scripts/band.mjs tool ls              # call a band tool; args as JSON or on stdin
   node scripts/band.mjs tool read '{"path":"chorus/main.js"}'
   node scripts/band.mjs say "Done, have a listen"   # reply to the user; ends the turn
   ```

   A turn is any number of `tool` calls followed by one `say`. The page stays
   in "band is working" until `say`. `tool` fails if no turn is open (send a
   message from the app first).

### Tools

| tool          | args                        | what it does                                           |
| ------------- | --------------------------- | ------------------------------------------------------ |
| `ls`          | none                        | song and clip files, with bar counts and notes         |
| `read`        | `path`                      | a file's content                                       |
| `write`       | `path`, `content`           | create or overwrite a file (validated first)           |
| `edit`        | `path`, `edits[{oldText, newText}]` | exact-text replacements in a file              |
| `mv`          | `from`, `to`                | rename a clip; song.json and `from` links follow       |
| `rm`          | `path`                      | delete a clip (refused while it's placed)              |
| `play`        | `target`                    | what the user hears: a clip ref, `"song"`, or `"9-16"` |
| `listen`      | `target`, optional `bars`   | offline render: per-bar level table plus spectrogram   |
| `listen_audio` | `target`, optional `bars`   | offline stereo WAV preview                              |
| `list_sounds` | optional `query`            | search sample and synth names                          |

By default `listen` and `listen_audio` print the path to a temporary PNG or
WAV. For a session bridge, pass `--json` to receive the media inline instead.

```sh
node scripts/band.mjs tool listen_audio '{"target":"9-12"}'
node scripts/band.mjs tool --json listen_audio '{"target":"verse/main","bars":4}'
```

The second command returns a JSON tool result with `isError` and a `content`
array. Forward the `type: "audio"` block (base64 `data`, `mimeType: "audio/wav"`)
to the session's audio input. Avoid printing the base64 into the model's text
context. HTTP drivers can request the same format by setting
`Accept: application/json` on `POST /tool` with a body such as
`{"name":"listen_audio","args":{"target":"9-12"}}`.

Pass long `write` content on stdin to avoid shell quoting:

```sh
node -e 'process.stdout.write(JSON.stringify({path:"chorus/main.js",content:require("fs").readFileSync("chorus.js","utf8")}))' \
  | node scripts/band.mjs tool write
```

### Driving from Claude Code

Tell Claude Code the relay is up and to play the band via `scripts/band.mjs`.
To keep it listening between messages, have it run `wait` as a background
command after every `say`. That way each new app message wakes it up without
you prompting it in the terminal:

```sh
until out=$(node scripts/band.mjs wait 2>&1) && [ -n "$out" ]; do :; done; echo "$out"
```

Each message the driver receives starts with context from the app: a
`<user-changes>` diff of your hand edits since the band last looked, and a
`<transport>` line saying what's playing.

## License

Pickup is free software under the [GNU AGPL v3.0](LICENSE) or later, like
[Strudel](https://strudel.cc), which it builds on. If you host a modified
version, you have to offer its source to your users.
