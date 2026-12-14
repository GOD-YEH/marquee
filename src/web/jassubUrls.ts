// Where the subtitle renderer's worker, WebAssembly and fallback font end up after Vite bundles
// them. Passed to JASSUB explicitly, because Vite can't follow the paths it builds at run time.
import workerUrl from 'jassub/dist/worker/worker.js?worker&url';
import wasmUrl from 'jassub/dist/wasm/jassub-worker.wasm?url';
import wasmWorkerUrl from 'jassub/dist/wasm/jassub-worker.js?url';
import modernWasmUrl from 'jassub/dist/wasm/jassub-worker-modern.wasm?url';
import modernWasmWorkerUrl from 'jassub/dist/wasm/jassub-worker-modern.js?url';
import defaultFont from 'jassub/dist/default.woff2?url';

const abs = (u: string) => new URL(u, location.href).href;

export default {
  workerUrl: abs(workerUrl),
  wasmUrl: abs(wasmUrl),
  wasmWorkerUrl: abs(wasmWorkerUrl),
  modernWasmUrl: abs(modernWasmUrl),
  modernWasmWorkerUrl: abs(modernWasmWorkerUrl),
  availableFonts: { 'liberation sans': abs(defaultFont) },
};
