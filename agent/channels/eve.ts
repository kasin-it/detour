import { eveChannel } from "eve/channels/eve";
import { localDev, none, vercelOidc } from "eve/channels/auth";

export default eveChannel({
  auth: [
    // Lets the eve TUI and your Vercel deployments reach the deployed agent.
    vercelOidc(),
    // Open on localhost for `eve dev` and the REPL; ignored in production.
    localDev(),
    // The agent itself asks for no sign-in. What keeps strangers out is Vercel Deployment
    // Protection on the project, set to "All Deployments": every URL, this route included,
    // answers only to people signed in to Vercel with access to the project. Turn that off and
    // anyone with the link can run the agent on your AI Gateway credits, so before a public
    // launch replace none() with real sign-in (Auth.js, Clerk, Sign in with Vercel).
    none(),
  ],
});
