# Together

Watch videos together in sync, with video calls and chat.

So far this is an empty room page: a movie area and a people area.

## Run it

You need Node.js 22.12 or newer.

```bash
npm install
npm run dev
```

Then open http://localhost:5173 in your browser.

## Who owns what

| Folder | Owner | What goes in it |
| --- | --- | --- |
| [`watch/`](watch) | Person A | Rooms, video player, sync, queue |
| [`people/`](people) | Person B | Calls, face tiles, layouts, chat |
| [`shared/`](shared) | Both | Colours, buttons, common formats |

## How we work

1. Make a branch for each piece of work, such as `b-calls`.
2. Push at the end of every session.
3. Open a pull request, and the other person checks it before merging.
4. Tell each other before changing `shared/`.

This repo is public. Keep keys, including the LiveKit secret, in a `.env` file, which Git ignores. Never paste them into code.
