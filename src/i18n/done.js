/**
 * The files whose interface text has moved into the catalogues (alpha 0.9).
 * Lint refuses plain-text labels in these (scripts/eslint-i18n.js), so a new
 * button or message arrives with a t() key. Add a file's glob here in the
 * same PR that moves its text over.
 */
export const I18N_DONE = [
  // Stage 2: the frame every page shares.
  'src/ui/Shell.js', 'src/ui/SideNav.js', 'src/ui/crumbs.js', 'src/ui/dialog.js', 'src/ui/SearchBox.js', 'src/ui/Support.js',
  'src/ui/drawer.js', 'src/ui/netlight.js', 'src/platform/idle.js', 'src/ui/EmptyState.js', 'src/ui/Menu.js', 'src/ui/toast.js',
  'src/ui/LanguageSwitch.js', 'src/pages/dashboard.js', 'src/pages/me.js', 'src/pages/login.js', 'src/pages/reset.js', 'src/pages/orgPicker.js',
  'src/pages/org.js', 'src/plugins.js', 'src/pages/site.js', 'src/site/fitNav.js',
  // Stage 3: Plan, the mapper and Assets.
  'src/strategy/**/*.js', 'src/studio/**/*.js', 'src/plandoc/**/*.js', 'src/designer/**/*.js',
];
