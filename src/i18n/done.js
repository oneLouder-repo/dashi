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
  'src/mapper.js', 'src/display/ActorView.js', 'src/display/ConnectorView.js', 'src/display/GroupView.js', 'src/display/LensView.js', 'src/display/MapView.js', 'src/display/geometry.js', 'src/display/related.js', 'src/lenses/crosswalk.js', 'src/lenses/index.js', 'src/lenses/tidy.js', 'src/persistence/file.js', 'src/systems/FacilitatePanel.js', 'src/systems/LoopsPanel.js', 'src/systems/PowerTray.js', 'src/systems/ThenNowTray.js', 'src/systems/boardNote.js', 'src/systems/live.js', 'src/systems/loops.js', 'src/systems/roles.js', 'src/systems/snapshots.js', 'src/systems/whatIf.js', 'src/tools/ConnectTool.js', 'src/tools/DataVizTool.js', 'src/tools/PanTool.js', 'src/tools/SelectTool.js', 'src/tools/connectDrag.js', 'src/tools/registry.js', 'src/ui/HoverCard.js', 'src/ui/Inspector.js', 'src/ui/InspectorPanel.js', 'src/ui/LabelEditor.js', 'src/ui/LayersPanel.js', 'src/ui/Toolbar.js', 'src/ui/Tooltip.js', 'src/ui/TopBar.js',
  'src/assets/**/*.js', 'src/platform/assetHub.js', 'src/platform/assets.js', 'src/ui/strategyLook.js',
  // Stage 4: Web and Listen.
  'src/sites/**/*.js', 'src/platform/siteDesign.js', 'src/platform/themes.js', 'src/platform/podcasts.js', 'src/platform/pages.js', 'src/platform/resources.js', 'src/ui/DevicePreview.js',
  'src/podcasts/featured.js', 'src/podcasts/main.js', 'src/podcasts/people.js', 'src/podcasts/show/face.js', 'src/podcasts/show/format.js', 'src/podcasts/show/player.js', 'src/podcasts/show/resolve.js', 'src/podcasts/studio/Files.js', 'src/podcasts/studio/Movie.js', 'src/podcasts/studio/Studio.js', 'src/podcasts/studio/audio.js', 'src/podcasts/studio/project.js', 'src/podcasts/studio/slides.js',
  // Stage 5: learning.
  'src/teach/**/*.js', 'src/learn/**/*.js', 'src/lyceum/**/*.js', 'src/convene/**/*.js', 'src/badge/**/*.js', 'src/lti/**/*.js', 'src/platform/convene.js',
  'src/learning/About.js', 'src/learning/aiMark.js', 'src/learning/badges.js', 'src/learning/cartridge.js', 'src/learning/checks.js', 'src/learning/collab.js', 'src/learning/commonCartridge.js', 'src/learning/distribution.js', 'src/learning/help.js', 'src/learning/lti.js', 'src/learning/lyceum.js', 'src/learning/records.js', 'src/learning/show.js', 'src/learning/xapi.js',
  // Stage 6a: the AI plugin and Critique.
  'src/ai/*.js', 'src/social/main.js',
  // Stage 6b: Rhizome and its Lab, EoViz, Place, Mobilize (help, seed and lens-zone files wait).
  'src/rhizome/LabView.js', 'src/rhizome/OutputView.js', 'src/rhizome/RackView.js', 'src/rhizome/Readout.js', 'src/rhizome/VisualiserView.js', 'src/rhizome/adapters.js', 'src/rhizome/ask.js', 'src/rhizome/facts.js', 'src/rhizome/harvest.js', 'src/rhizome/harvestSources.js', 'src/rhizome/labAlgo.js', 'src/rhizome/labConsole.js', 'src/rhizome/labList.js', 'src/rhizome/labPlayer.js', 'src/rhizome/labSound.js', 'src/rhizome/main.js', 'src/rhizome/measures.js', 'src/rhizome/neuro.js', 'src/rhizome/rack.js', 'src/rhizome/rackGraph.js', 'src/rhizome/report.js', 'src/rhizome/rules.js', 'src/rhizome/setup.js', 'src/rhizome/tabs.js', 'src/rhizome/tips.js', 'src/rhizome/visualiser.js', 'src/eoviz/formats.js', 'src/eoviz/main.js', 'src/eoviz/model.js', 'src/eoviz/ocean.js', 'src/eoviz/oceanViews.js', 'src/eoviz/studio.js', 'src/eoviz/viz.js', 'src/eoviz/windows.js', 'src/place/basemaps.js', 'src/place/facts.js', 'src/place/main.js', 'src/place/model.js', 'src/mobilize/academic.js', 'src/mobilize/academicPage.js', 'src/mobilize/main.js', 'src/mobilize/model.js', 'src/mobilize/reports.js', 'src/mobilize/stage2.js',
  // Stage 6c: Hub, dashboards and charts, Library, Graph, the command box and shared tools.
  'src/hub/main.js', 'src/library/exports.js', 'src/library/Reader.js', 'src/library/DashiTools.js', 'src/library/main.js', 'src/platform/library.js', 'src/palette/StoriesTool.js', 'src/palette/ChartDesigner.js', 'src/palette/DataTool.js', 'src/palette/DashboardsTool.js', 'src/palette/ImpactTool.js', 'src/palette/PostcardTool.js', 'src/palette/FeedbackTool.js', 'src/palette/HomeTool.js', 'src/palette/DataGrid.js', 'src/palette/main.js', 'src/palette/ReportTrack.js', 'src/palette/FunderReportsTool.js', 'src/charts/widgets.js', 'src/charts/CalculatorView.js', 'src/charts/StoryView.js', 'src/charts/Player.js', 'src/platform/dashboards.js', 'src/platform/feedback.js', 'src/platform/reportTrack.js', 'src/platform/palettes.js', 'src/platform/intents.js', 'src/platform/search.js', 'src/graph/main.js', 'src/ui/AssetChooser.js', 'src/ui/StoryEditor.js', 'src/ui/Sunburst.js', 'src/ui/MapHelp.js', 'src/ui/PaletteBuilder.js', 'src/ui/MapConnections.js', 'src/ui/CommandBox.js', 'src/ui/addToToolbox.js', 'src/ui/wheel.js', 'src/ui/MapDetails.js', 'src/ui/mapInfo.js', 'src/ui/art.js', 'src/ui/DockPanels.js', 'src/ui/mode.js', 'src/ui/standIn.js', 'src/ui/images.js', 'src/ui/TagSuggest.js', 'src/ui/fitTabs.js', 'src/ui/PhotoRow.js', 'src/pluginViews/index.js', 'src/pages/plugin.js', 'src/pages/commons.js', 'src/pages/search.js', 'src/charts/DashboardView.js',
  // Stage 9: public sites and Dashi's own pages.
  'src/site/share.js', 'src/site/feedbackForm.js', 'src/site/publicMap.js', 'src/site/resources.js', 'src/site/station.js', 'src/pages/sales.js',
  // The sales site's page editor (2026-12-05).
  'src/pages/salesCms.js',
  // Groove, a personal experiment (2026-12-05).
  'src/groove/**/*.js',
  // Communities of Practice (Tamarack stage 4, 2026-12-06).
  'src/practice/**/*.js', 'src/core/xlsxRead.js', 'src/pages/national.js', 'src/platform/national.js',
];
