/**
 * Rhizome Lab's experiments, as a light list other plugins can read without
 * loading the Lab itself: Teach links them into course blocks (LinkPicker).
 */
import { t } from '../i18n/index.js';

export const LAB_EXPERIMENTS = [
  { id: 'console', name: t('rhizome.lab.name.console'), icon: 'code', line: t('rhizome.auto.labList.askTheNetworkInA') },
  { id: 'rack', name: t('rhizome.lab.name.rack'), icon: 'connect', href: '#rack', line: t('rhizome.auto.labList.patchModulesTogetherTwinRacks') },
  { id: 'communities', name: t('rhizome.lab.name.communities'), icon: 'sec-graph', line: t('rhizome.auto.labList.howTheNetworkSplitsInto') },
  { id: 'brokers', name: t('rhizome.lab.name.brokers'), icon: 'connect', line: t('rhizome.auto.labList.whoBridgesGroupsThatWould') },
  { id: 'ties', name: t('rhizome.lab.name.ties'), icon: 'spark', line: t('rhizome.auto.labList.pairsWhoShareContactsBut') },
  { id: 'shapes', name: t('rhizome.lab.name.shapes'), icon: 'tidy', line: t('rhizome.auto.labList.whatShouldBeThereAnd') },
  { id: 'hive', name: t('rhizome.lab.name.hive'), icon: 'chart', line: t('rhizome.auto.labList.theNetworkOnThreeAxes') },
  { id: 'sound', name: t('rhizome.lab.name.sound'), icon: 'flask', line: t('rhizome.auto.labList.farBeyondTheGraphThe') },
];
