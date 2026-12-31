# Together

Watch videos together in sync, with video calls and chat.

So far you can start a room, share its link, see who is in it, and watch a YouTube, MP4 or WebM video in sync, with the host in control and a queue anyone can add to. For Netflix and similar, a countdown helps everyone press play at the same moment. There are no calls yet.

## Run it

You need Node.js 22.18 or newer.

```bash
npm install
npm run dev
```

Then open http://localhost:5173 in your browser.

To try being a second person, open the invite link in a private window. While you run it this way, the link works only on your own computer.

Changes to the page show up by themselves. After changing the server (`shared/server.ts` or `watch/rooms.ts`), stop it with Ctrl+C and run `npm run dev` again.

Run the checks with `npm test` and `npm run build`.

## Put it online

`render.yaml` holds the settings for [Render](https://render.com). There, choose **New**, then **Blueprint**, and pick this repo.

On the free plan the site sleeps after 15 minutes without visitors, and takes about a minute to wake up. Rooms end when it sleeps or updates.

To try the online version on your own computer, run `npm run build` and then `npm start`.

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
