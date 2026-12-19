import { createServer } from "node:http";
import { miningServer } from "./server.mjs";

const server = createServer();
server.on("request", miningServer(server, "https://fluffest.com"));
server.listen(47183, "127.0.0.1", () => console.log("Kotoba video helper ready on 127.0.0.1:47183"));
for (const event of ["SIGINT", "SIGTERM"]) process.once(event, () => {
  server.close();
  server.closeAllConnections();
});
