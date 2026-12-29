PROJECT: Together, a desktop web app where up to 8 friends watch a video in sync while on a video call. Private use with friends. No sign-up.

STACK: TypeScript, React + Vite, Node + Socket.IO, SQLite, LiveKit Cloud free plan for calls.

VERSION 1: temporary rooms with invite links, YouTube and direct MP4/WebM links, synced play/pause/seek, late joiners catch up, webcams and mics, volume per person, Cinema/Together/Social layouts, chat, reactions, queue, host controls, and a 3-2-1 countdown for Netflix and similar.
NOT NOW: accounts, uploads, permanent rooms, friends lists, mobile.

RULES:
- Nothing may cover the YouTube player. Faces dock beside it and float only over direct video files.
- Never bypass DRM.
- The server holds the playback state and checks every host action.
- Secrets go in .env only. The repo is public.
- No fake buttons. Test each feature before moving on.
- Person A owns watch/, Person B owns people/, both share shared/.
- Work on a branch and open a pull request.
- Keep telling me what you are working on, in simple words.

FIRST TASK: build only the shared starter: project setup, an empty dark room page with a movie area and a people area, and shared colours, font and Person type (id, name, isHost). Run it, tell me how to open it, then stop.
(Status: done in the `shared-starter` branch. Do not build it again.)
