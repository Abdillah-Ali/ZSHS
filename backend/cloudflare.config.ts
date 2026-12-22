import { bindings, defineConfig } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

export default defineConfig({
	worker: {
		name: "backend",
		compatibilityDate: "2026-12-17",
		compatibilityFlags: ["nodejs_compat"],
		entrypoint,
		observability: {
			enabled: true,
			logs: { enabled: true },
			traces: { enabled: true, headSamplingRate: 0.05 },
			issues: { enabled: true },
		},
		env: {
			WORLD: bindings.text("World"),
			HYPERDRIVE: bindings.hyperdrive({
				id: "2cb44fcb736d49e182f08c284e9a6b53",
				dev: {
					remote: true,
				},
			}),
		},
	},
});
