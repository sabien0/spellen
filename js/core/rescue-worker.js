// Web Worker: Spider positions (oldest first) -> { result: { index, path } | null }.
import { findRescue } from '../games/spider/rescue.js';

globalThis.onmessage = (e) => globalThis.postMessage({ result: findRescue(e.data) });
