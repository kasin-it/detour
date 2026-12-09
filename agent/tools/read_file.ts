import { disableTool } from "eve/tools";

// Detour plans road trips; it has no use for a shell or a file system. Left on, the model
// sometimes wandered into the sandbox (`date -I`, reading /workspace) and the trace showed a
// failed step that had nothing to do with the trip.
export default disableTool();
