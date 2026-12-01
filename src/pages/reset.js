import { h } from '../ui/dom.js';
import { Wordmark } from '../ui/Wordmark.js';
import { t } from '../i18n/index.js';

/**
 * Passwords by email.
 *   reset.html                    ask for a link: "Forgot your password?"
 *   reset.html?token=…            set a new password from that link
 *   reset.html?token=…&invite=1   the same, from an invitation to an org
 */
const app = document.querySelector('#app');
const params = new URLSearchParams(location.search);
const tokenParam = params.get('token');
const invited = params.get('invite') === '1';
const post = (url, body) => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-toolbox': '1' }, body: JSON.stringify(body) });
const message = h('p', { class: 'login-error', role: 'alert' });
const box = (...children) => app.replaceChildren(h('div', { class: 'login-wrap' }, h('div', { class: 'login-box card' }, h('p', { class: 'eyebrow' }, Wordmark(20)), ...children)));

if (tokenParam) {
  // Keep the token out of the address bar (and so out of history and screenshots).
  history.replaceState(null, '', location.pathname + (invited ? '?invite=1' : ''));
  const pw = h('input', { class: 'input w-full', type: 'password', autocomplete: 'new-password', required: true, minlength: 10, 'aria-label': t('auth.reset.newPassword') });
  const again = h('input', { class: 'input w-full', type: 'password', autocomplete: 'new-password', required: true, 'aria-label': t('auth.reset.theSameAgain') });
  box(
    h('h1', {}, invited ? t('auth.reset.welcomeToDashi') : t('auth.reset.setANewPassword')),
    invited && h('p', {}, t('auth.reset.chooseAPasswordToSign')),
    h('form', { class: 'login-form', onsubmit: async (e) => {
      e.preventDefault();
      message.textContent = '';
      if (pw.value !== again.value) { message.textContent = t('auth.noMatch'); return; }
      const res = await post('/api/auth/reset', { token: tokenParam, password: pw.value });
      if (res.ok) location.assign('/');
      else message.textContent = (await res.json().catch(() => ({}))).error ?? t('auth.didntWork');
    } },
      h('label', { class: 'fieldset' }, h('span', { class: 'fieldset-legend' }, t('auth.reset.newPassword10CharactersOr')), pw),
      h('label', { class: 'fieldset' }, h('span', { class: 'fieldset-legend' }, t('auth.reset.theSameAgain')), again),
      message,
      h('button', { class: 'btn btn-primary w-full', type: 'submit' }, invited ? t('auth.reset.setPasswordAndSignIn') : t('auth.reset.saveAndSignIn'))));
  pw.focus();
} else {
  const email = h('input', { class: 'input w-full', type: 'email', autocomplete: 'username', required: true, placeholder: t('auth.login.youExampleOrg'), 'aria-label': t('auth.login.email') });
  box(
    h('h1', {}, t('auth.login.forgotYourPassword')),
    h('p', {}, t('auth.reset.typeTheEmailYouSign')),
    h('form', { class: 'login-form', onsubmit: async (e) => {
      e.preventDefault();
      const res = await post('/api/auth/reset/request', { email: email.value });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) { message.textContent = out.error ?? t('auth.didntWork'); return; }
      box(h('h1', {}, t('auth.reset.checkYourEmail')),
        h('p', {}, t('auth.resetSent', { email: email.value })),
        !out.mail && h('p', { class: 'muted small' }, t('auth.reset.thisServerHasNoEmail')),
        h('p', {}, h('a', { href: '/login.html' }, t('auth.reset.backToSignIn'))));
    } },
      h('label', { class: 'fieldset' }, h('span', { class: 'fieldset-legend' }, t('auth.login.email')), email),
      message,
      h('button', { class: 'btn btn-primary w-full', type: 'submit' }, t('auth.reset.sendMeALink')),
      h('p', { class: 'muted small' }, h('a', { href: '/login.html' }, t('auth.reset.backToSignIn')))));
  email.focus();
}
