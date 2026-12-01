/**
 * The English catalogue: every area's file, merged. English is the source of
 * every string and the fallback when another language lacks one. Add an area
 * here when its file is made (the key test checks every area is listed).
 */
import { merge } from '../core.js';
import core from './core.js';

export default merge(core);
