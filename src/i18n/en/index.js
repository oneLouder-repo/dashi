/**
 * The English catalogue: every area's file, merged. English is the source of
 * every string and the fallback when another language lacks one. Add an area
 * here when its file is made (the key test checks every area is listed).
 */
import { merge } from '../core.js';
import core from './core.js';
import shell from './shell.js';
import home from './home.js';
import me from './me.js';
import auth from './auth.js';
import org from './org.js';
import plugins from './plugins.js';
import site from './site.js';
import plan from './plan.js';
import mapper from './mapper.js';
import assets from './assets.js';
import web from './web.js';
import listen from './listen.js';
import learn from './learn.js';
import ai from './ai.js';
import critique from './critique.js';
import rhizome from './rhizome.js';
import eoviz from './eoviz.js';
import place from './place.js';
import mobilize from './mobilize.js';
import hub from './hub.js';
import library from './library.js';
import dashboards from './dashboards.js';
import graph from './graph.js';
import tools from './tools.js';
import mail from './mail.js';
import sales from './sales.js';
import groove from './groove.js';
import practice from './practice.js';

export default merge(core, shell, home, me, auth, org, plugins, site, plan, mapper, assets, web, listen, learn, ai, critique, rhizome, eoviz, place, mobilize, hub, library, dashboards, graph, tools, mail, sales, groove, practice);
