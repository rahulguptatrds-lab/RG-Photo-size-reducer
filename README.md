# RG Online Photo Size Reducer

This app provides browser-based photo compression and temporary phone upload links. Users need only a browser once it is deployed.

## Deployment

Deploy this directory to a Node.js hosting service or a container host. Use `npm start` as the start command. No dependencies need installing. Set `PORT` to the port supplied by the host and set `PUBLIC_URL` to the app's public HTTPS origin, for example `https://your-app.example`. Configure the host to terminate HTTPS and forward traffic to the app. Open that public URL to use the reducer.

The app holds uploads in memory for up to 15 minutes and removes them when the desktop retrieves them. Links work once. A restart removes pending uploads. Use a single server instance because sessions are held in memory. For a production service with public traffic, add hosting-level rate limiting and monitoring. The built-in limits are intended for a small deployment.

## Local testing

Run `npm start` and open `http://localhost:8765`. This default address is for local testing only. Phone links need a publicly reachable HTTPS deployment and the matching `PUBLIC_URL` setting.
