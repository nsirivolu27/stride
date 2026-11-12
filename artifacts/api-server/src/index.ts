import app from "./app";
import { logger } from "./lib/logger";

const rawPort = process.env.PORT || "3001";

const port = Number(rawPort);

if (!Number.isInteger(port) || port <= 0 || port > 65535) {
  throw new Error("PORT must be an integer between 1 and 65535");
}

const host =
  process.env.HOST || (process.env.REPL_ID ? "0.0.0.0" : "127.0.0.1");
app.listen(port, host, (err) => {
  if (err) {
    logger.error({ err }, "Error listening on port");
    process.exit(1);
  }

  logger.info({ host, port }, "Server listening");
});
