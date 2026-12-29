# Together

Watch videos together in sync, with video calls and chat.

No app code yet. This is the starting layout.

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
