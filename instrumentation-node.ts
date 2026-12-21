import { warnAboutProductionEnv } from "./lib/checkProductionEnv";
import net from "node:net";

// Node gives each address of a host only 250 ms to connect before trying
// the next one (IPv4/IPv6 "happy eyeballs"). On high-latency networks the
// connection to Neon (or OpenRouter/ZenRows) can take longer than that, and
// when IPv6 is unreachable every attempt fails, so queries randomly fail
// with "fetch failed … ETIMEDOUT". Measured from a client ~200-260 ms away
// from Neon us-east-1: 2/20 requests failed at 250 ms, 0/20 at 1000 ms.
net.setDefaultAutoSelectFamilyAttemptTimeout(1000);

// Warn in the logs if production still uses development settings.
warnAboutProductionEnv();
