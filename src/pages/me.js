import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { Shell, Avatar } from '../ui/Shell.js';
import { readImage } from '../ui/images.js';
import { Store } from '../core/Store.js';
import { applyCollectionOp, col } from '../core/collections.js';
import { autosaveDoc, session } from '../platform/storage.js';
import { loadAll } from '../platform/docs.js';
import { ROLES } from '../platform/org.js';
import { currentUser } from '../platform/session.js';
import { statusById, taskSummary, ancestors, NODE_TYPES } from '../platform/strategy.js';
import { mapsFor } from '../platform/maps.js';
import { short, today, addDays } from '../strategy/dates.js';
import { uiAlert, uiForm, uiPanel } from '../ui/dialog.js';
import { linkTo } from '../plugins.js';
import { duesFor, RAMP_DAYS } from '../platform/reportTrack.js';
import { LanguagePicker } from '../ui/LanguageSwitch.js';
import { t } from '../i18n/index.js';

/**
 * My profile: the signed-in person's picture and details, the strategic
 * areas they follow, and everything that is theirs across the plugins:
 * tasks, workplans, dashboards, maps and shows.
 */
const docs = loadAll();
const store = new Store(docs.org, applyCollectionOp);
autosaveDoc('org', store, 150);
const app = document.querySelector('#app');
const now = today();

function render() {
  const org = store.doc;
  Shell(document.querySelector('#shell'), { current: 'me', org });
  const me = currentUser(org);
  if (!me) return app.replaceChildren(h('div', { class: 'page' }, h('p', { class: 'empty' }, t('me.me.thisOrgHasNoStaff'))));
  const update = (patch) => store.apply(col.update('staff', me.id, patch));
  const role = ROLES.find((r) => r.id === me.roleId);
  const hostedNotAdmin = !!session() && !session().canAdmin;
  const nodes = Object.values(docs.strategy.nodes);
  const myTasks = nodes.filter((n) => n.type === 'task' && (n.assigneeIds ?? []).includes(me.id)).sort((a, b) => (a.end ?? '9999').localeCompare(b.end ?? '9999'));
  const myWorkplans = nodes.filter((n) => n.type === 'workplan' && ((n.staffIds ?? []).includes(me.id) || (n.teamIds ?? []).some((tt) => (me.teamIds ?? []).includes(tt))));
  const areas = nodes.filter((n) => n.type === 'objective' || n.type === 'goal');
  const followed = areas.filter((n) => (me.interests ?? []).includes(n.id));
  const myDashboards = Object.values(docs.dashboards.dashboards).filter((d) => d.createdBy === me.id);
  const myMaps = mapsFor(docs.maps, me.id);
  const myShows = Object.values(docs.podcasts.podcasts).filter((p) => (p.hostIds ?? []).includes(me.id));
  // Reports to funders: the ones I look after, or every one for admins and leads when I look after none.
  const mineDues = duesFor(docs.dashboards, me.id, now, { reports: docs.dashboards.reports ?? {} });
  const leadsAll = !mineDues.length && ['admin', 'lead'].includes(me.roleId);
  const myDues = (leadsAll ? duesFor(docs.dashboards, me.id, now, { all: true, reports: docs.dashboards.reports ?? {} }) : mineDues).filter((x) => x.state.phase !== 'later' || x.state.daysLeft <= RAMP_DAYS + 30).slice(0, 5);
  const open = myTasks.filter((tt) => tt.status !== 'done');
  const soon = addDays(now, 14);
  const groups = [
    { id: 'overdue', label: t('me.me.overdue'), tasks: open.filter((tt) => tt.end && tt.end < now) },
    { id: 'soon', label: t('me.me.nextTwoWeeks'), tasks: open.filter((tt) => tt.end && tt.end >= now && tt.end <= soon) },
    { id: 'later', label: t('me.me.later'), tasks: open.filter((tt) => !tt.end || tt.end > soon) },
    { id: 'done', label: t('me.me.done'), tasks: myTasks.filter((tt) => tt.status === 'done') },
  ];

  const card = (title, count, body, extra = {}) => h('section', { class: `me-card ${extra.cls ?? ''}` },
    h('div', { class: 'me-card-head' }, extra.icon && icon(extra.icon, 18), h('h2', {}, title), count != null && h('span', { class: 'me-count' }, String(count)), h('span', { class: 'spacer' }), extra.action),
    body);
  const empty = (text) => h('p', { class: 'me-empty' }, text);
  const contact = [
    me.email && [icon('mail', 15), h('a', { href: `mailto:${me.email}` }, me.email)],
    me.phone && [icon('phone', 15), h('a', { href: `tel:${me.phone.replace(/[^\d+]/g, '')}` }, me.phone)],
    me.location && [icon('pin', 15), h('span', {}, me.location)],
  ].filter(Boolean).map((bits) => h('span', { class: 'me-contact-item' }, bits));

  app.replaceChildren(h('div', { class: 'page me-page' },
    h('section', { class: 'me-hero' },
      h('div', { class: 'me-hero-main' },
        h('label', { class: 'me-avatar', title: t('me.me.changeYourPicture') },
          Avatar(me, 104),
          h('span', { class: 'me-avatar-edit' }, icon('upload', 16), t('me.me.change')),
          h('input', { type: 'file', accept: 'image/*', class: 'sr-only', onchange: async (e) => {
            try { update({ avatar: await readImage(e.target.files[0], 192) }); } catch (err) { uiAlert(err.message, { title: t('me.me.thatPictureDidntWork'), kind: 'error' }); }
          } })),
        h('div', { class: 'me-id' },
          h('p', { class: 'me-greet' }, greeting()),
          h('h1', {}, me.name, me.pronouns && h('span', { class: 'me-pronouns' }, me.pronouns)),
          h('p', { class: 'me-title' }, [me.title || t('me.addTitle'), role?.label].filter(Boolean).join(' · ')),
          contact.length > 0 && h('div', { class: 'me-contact' }, contact),
          h('div', { class: 'me-chips' },
            (me.teamIds ?? []).map((tid) => org.teams[tid] && h('span', { class: 'me-team', style: `--team:${org.teams[tid].color}` }, org.teams[tid].name)))),
        h('div', { class: 'me-hero-actions' },
          h('button', { class: 'btn btn-sm btn-primary', onclick: () => editProfile(me, update, hostedNotAdmin) }, icon('pencil', 14), t('me.me.editProfile')),
          me.avatar && h('button', { class: 'btn btn-sm btn-ghost', onclick: () => update({ avatar: null }) }, t('me.me.removePicture')),
          LanguagePicker())),
      h('div', { class: 'me-stats' },
        stat(open.length, t('me.me.openTasks'), 'features'),
        stat(groups[0].tasks.length, t('me.stat.overdue'), 'warn', groups[0].tasks.length ? 'alert' : ''),
        stat(groups[1].tasks.length, t('me.me.dueIn2Weeks'), 'calendar'),
        stat(myWorkplans.length, t('me.stat.workplans'), 'sec-strategy'),
        stat(myMaps.length, t('me.stat.maps'), 'sec-mapper'),
        stat(myDashboards.length, t('me.stat.dashboards'), 'sec-data'))),

    h('div', { class: 'me-layout' },
      h('div', { class: 'me-main' },
        card(t('me.me.myTasks'), open.length, myTasks.length
          ? h('div', { class: 'me-taskgroups' }, groups.filter((g) => g.tasks.length).map((g) =>
              h('details', { class: `me-taskgroup ${g.id}`, open: g.id !== 'done' },
                h('summary', {}, h('span', {}, g.label), h('span', { class: 'me-count' }, String(g.tasks.length))),
                h('ul', { class: 'me-tasks' }, g.tasks.map((tt) => h('li', { class: tt.status === 'done' ? 'done' : '' },
                  h('span', { class: 'me-dot', style: `background:${statusById[tt.status].color}`, title: statusById[tt.status].label }),
                  h('div', { class: 'me-task-text' },
                    h('a', { href: linkTo('strategy', `#${tt.id}`) }, tt.title),
                    h('small', {}, docs.strategy.nodes[tt.parentId]?.title ?? '')),
                  h('span', { class: `me-when ${g.id}` }, tt.end ? short(tt.end) : t('me.me.noDate'))))))))
          : empty(t('me.me.noTasksAssignedToYou')),
          { icon: 'features', cls: 'tasks' }),
        myDues.length > 0 && card(leadsAll ? t('me.me.reportsToFunders') : t('me.me.myReportsToFunders'), myDues.length,
          h('ul', { class: 'me-tasks me-reports' }, myDues.map(({ grant, due, state }) => h('li', { class: `rt-${state.phase}` },
            h('span', { class: 'me-diamond', 'aria-hidden': 'true' }),
            h('div', { class: 'me-task-text' },
              h('a', { href: linkTo('palette', '#reports') }, t(due.kind === 'final' ? 'me.report.final' : 'me.report.interim', { funder: grant.funder })),
              h('small', {}, state.phase === 'later' ? t('me.report.rampStarts', { date: short(addDays(due.due, -RAMP_DAYS)) }) : state.current ? t(state.late.length ? 'me.report.late' : 'me.report.now', { step: state.current.label }) : t('me.report.ready'))),
            h('span', { class: `me-when ${state.phase === 'overdue' || state.late.length ? 'overdue' : 'soon'}` }, short(due.due))))),
          { icon: 'handshake', cls: 'reports' }),
        card(t('me.me.myWorkplans'), myWorkplans.length, myWorkplans.length
          ? h('ul', { class: 'me-workplans' }, myWorkplans.map((w) => {
              const s = taskSummary(docs.strategy, w.id);
              const pct = s.total ? Math.round((s.done / s.total) * 100) : 0;
              return h('li', {},
                h('a', { href: linkTo('strategy', `#${w.id}`), class: 'me-wp-title' }, w.title),
                h('small', { class: 'muted' }, ancestors(docs.strategy, w.id).filter((a) => a.type === 'goal' || a.type === 'objective').map((a) => a.title).join(' › ')),
                h('div', { class: 'me-wp-bar' }, h('progress', { class: 'progress progress-primary', value: s.done, max: s.total || 1, 'aria-label': t('me.tasksDone', { done: s.done, n: s.total }) }), h('span', {}, `${s.done}/${s.total} · ${pct}%`)));
            }))
          : empty(t('me.me.youArentOnAnyWorkplans')), { icon: 'sec-strategy' })),

      h('aside', { class: 'me-side' },
        card(t('me.me.aboutMe'), null, h('div', { class: 'me-about' },
          me.bio ? h('p', {}, me.bio) : h('p', { class: 'muted' }, t('me.me.aLineOrTwoAbout')),
          h('button', { class: 'btn btn-xs btn-ghost', onclick: () => editProfile(me, update, hostedNotAdmin) }, me.bio ? t('me.me.edit') : t('me.me.writeAShortBio'))),
          { icon: 'userCircle' }),
        card(t('me.me.areasIFollow'), followed.length, h('div', {},
          followed.length
            ? h('ul', { class: 'me-areas' }, followed.map((n) => {
                const s = taskSummary(docs.strategy, n.id);
                return h('li', {},
                  h('span', { class: 'glyph' }, NODE_TYPES[n.type].glyph),
                  h('div', { class: 'me-area-text' }, h('a', { href: linkTo('strategy', `#${n.id}`) }, n.title),
                    h('div', { class: 'me-wp-bar' }, h('progress', { class: 'progress progress-primary', value: s.done, max: s.total || 1 }), h('span', {}, `${s.done}/${s.total}`))));
              }))
            : empty(t('me.me.followTheObjectivesAndGoals'))),
          { icon: 'target', action: h('button', { class: 'btn btn-xs', onclick: () => chooseAreas(me, areas, update) }, followed.length ? t('me.me.change') : t('me.me.choose')) }),
        card(t('me.me.myEcosystemMaps'), myMaps.length, myMaps.length
          ? h('ul', { class: 'me-links' }, myMaps.map((m) => h('li', {}, h('a', { href: linkTo('mapper', `#${m.id}`) }, m.title),
              h('small', {}, [t('me.count.actors', { n: Object.keys(docs.mapContents[m.id]?.actors ?? {}).length }), m.ownerId === me.id ? t('me.owner') : t('me.member')].join(' · ')))))
          : empty(t('me.me.youDontOwnOrBelong')), { icon: 'sec-mapper' }),
        card(t('me.me.dashboardsIMade'), myDashboards.length, myDashboards.length
          ? h('ul', { class: 'me-links' }, myDashboards.map((d) => h('li', {}, h('a', { href: linkTo('palette', `#${d.id}`) }, d.title), h('small', {}, [t('me.count.widgets', { n: d.widgets.length }), ({ public: t('me.public'), private: t('me.private') })[d.visibility] ?? d.visibility].join(' · ')))))
          : empty(t('me.me.makeOneFromAnObjective')), { icon: 'sec-data' }),
        myShows.length > 0 && card(t('me.me.showsIHost'), myShows.length,
          h('ul', { class: 'me-links' }, myShows.map((p) => h('li', {}, h('a', { href: linkTo('podcasts', `#series/${p.id}`) }, p.title), h('small', {}, p.category)))), { icon: 'sec-podcasts' }))),
    h('p', { class: 'note' }, session() ? t('me.me.yourNameTitlePictureContact') : t('me.me.accountsAreMockedForNow')),
  ));
}

function greeting() {
  const hr = new Date().getHours();
  return hr < 12 ? t('me.hello.morning') : hr < 18 ? t('me.hello.afternoon') : t('me.hello.evening');
}

async function editProfile(me, update, emailLocked) {
  const v = await uiForm({
    title: t('me.me.editYourProfile'), ok: t('me.me.saveProfile'), wide: true,
    fields: [
      { half: true, name: 'name', label: t('me.me.name'), value: me.name, required: true, autocomplete: 'name' },
      { half: true, name: 'pronouns', label: t('me.me.pronouns'), value: me.pronouns ?? '', placeholder: t('me.me.eGSheHerThey'), help: t('me.me.optionalShownBesideYourName') },
      { half: true, name: 'title', label: t('me.me.jobTitle'), value: me.title ?? '', placeholder: t('me.me.eGProgramManager'), autocomplete: 'organization-title' },
      { half: true, name: 'email', label: t('me.me.email'), type: 'email', value: me.email ?? '', readonly: emailLocked, help: emailLocked ? t('me.me.yourSignInEmailYour') : t('me.me.alsoYourSignInEmail'), autocomplete: 'email' },
      { half: true, name: 'phone', label: t('me.me.phone'), type: 'tel', value: me.phone ?? '', placeholder: t('me.me.optional'), autocomplete: 'tel' },
      { half: true, name: 'location', label: t('me.me.whereYouWork'), value: me.location ?? '', placeholder: t('me.me.eGHalifaxOrRemote') },
      { name: 'bio', label: t('me.me.aboutYou'), type: 'textarea', value: me.bio ?? '', placeholder: t('me.me.aLineOrTwoAbout2') },
    ],
    validate: (x) => { if (!x.name.trim()) throw new Error(t('me.me.yourNameCantBeEmpty')); },
  });
  if (!v) return;
  const patch = { name: v.name.trim(), pronouns: v.pronouns.trim(), title: v.title.trim(), phone: v.phone.trim(), location: v.location.trim(), bio: v.bio.trim() };
  if (!emailLocked) patch.email = v.email.trim();
  update(patch);
}

async function chooseAreas(me, areas, update) {
  const picked = new Set(me.interests ?? []);
  const out = await uiPanel({
    title: t('me.me.areasYouFollow'), message: t('me.followHelp'), ok: t('me.me.save'), cancel: t('me.me.cancel'),
    build: (set) => {
      set([...picked]);
      return h('ul', { class: 'me-pick' }, areas.map((n) => h('li', {}, h('label', {},
        h('input', { type: 'checkbox', class: 'checkbox checkbox-sm checkbox-primary', checked: picked.has(n.id), onchange: (e) => { if (e.target.checked) picked.add(n.id); else picked.delete(n.id); set([...picked]); } }),
        h('span', { class: 'glyph' }, NODE_TYPES[n.type].glyph), h('span', {}, n.title), h('small', { class: 'muted' }, n.type)))));
    },
  });
  if (out) update({ interests: out });
}

const stat = (n, label, ic, cls = '') => h('div', { class: `me-stat ${cls}` }, icon(ic, 16), h('strong', {}, String(n)), h('span', {}, label));

store.addEventListener('change', render);
render();
