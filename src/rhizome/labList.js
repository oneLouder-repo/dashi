/**
 * Rhizome Lab's experiments, as a light list other plugins can read without
 * loading the Lab itself: Teach links them into course blocks (LinkPicker).
 */
import { t } from '../i18n/index.js';

export const LAB_EXPERIMENTS = [
  { id: 'console', name: 'Console', icon: 'code', line: t('rhizome.auto.labList.askTheNetworkInA') },
  { id: 'rack', name: 'The rack', icon: 'connect', href: '#rack', line: t('rhizome.auto.labList.patchModulesTogetherTwinRacks') },
  { id: 'communities', name: 'Communities', icon: 'sec-graph', line: t('rhizome.auto.labList.howTheNetworkSplitsInto') },
  { id: 'brokers', name: 'Brokers', icon: 'connect', line: t('rhizome.auto.labList.whoBridgesGroupsThatWould') },
  { id: 'ties', name: 'Ties worth making', icon: 'spark', line: t('rhizome.auto.labList.pairsWhoShareContactsBut') },
  { id: 'shapes', name: 'Shape checks', icon: 'tidy', line: t('rhizome.auto.labList.whatShouldBeThereAnd') },
  { id: 'hive', name: 'Hive plot', icon: 'chart', line: t('rhizome.auto.labList.theNetworkOnThreeAxes') },
  { id: 'sound', name: 'Sound', icon: 'flask', line: t('rhizome.auto.labList.farBeyondTheGraphThe') },
];
