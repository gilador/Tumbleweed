// Puts the landing page and the domain file (landing/) at the root of dist/, next to the app in dist/app/.
import { cpSync } from "node:fs";

const core = new URL("../", import.meta.url);
cpSync(new URL("landing/", core), new URL("dist/", core), { recursive: true });
