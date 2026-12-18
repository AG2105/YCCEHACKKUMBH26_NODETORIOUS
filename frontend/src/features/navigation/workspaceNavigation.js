import { Activity, BookOpen, Boxes, Database, Dna, FileBarChart2, FileCheck2, FileUp, FlaskConical, FolderOpen, GitBranch, Globe, LayoutDashboard, Microscope, Network, Play, Plus, Radar, Settings, ShieldCheck, SlidersHorizontal, Sparkles, UserRound } from 'lucide-react';
const profile = (suffix = '') => context => `/app/profiles/${context.profileId}${suffix ? `/${suffix}` : ''}`;
const analysis = (suffix = '') => context => `/app/analyses/${context.analysisId}${suffix ? `/${suffix}` : ''}`;
export const navigationGroups = [{
  id: 'workspace',
  label: 'Workspace',
  icon: LayoutDashboard,
  description: 'Organize cases and start your research.',
  items: [{
    label: 'Dashboard',
    icon: LayoutDashboard,
    to: '/app',
    description: 'Your research at a glance'
  }, {
    label: 'Research Cases',
    icon: FolderOpen,
    to: '/app/cases',
    description: 'Manage cases and genomic profiles'
  }, {
    label: 'New research case',
    icon: Plus,
    to: '/app/cases/new',
    description: 'Create a case for your next investigation'
  }]
}, {
  id: 'genomics',
  label: 'Genomic exploration',
  icon: Dna,
  description: 'Inspect and understand your mutation data.',
  items: [{
    label: 'Profile Overview',
    icon: Dna,
    context: 'profile',
    to: profile()
  }, {
    label: 'Mutation Explorer',
    icon: Microscope,
    context: 'profile',
    to: profile('mutations')
  }, {
    label: 'Data Quality',
    icon: FileCheck2,
    context: 'profile',
    to: profile('quality')
  }, {
    label: 'Genome Browser',
    visualiser: true,
    icon: Activity,
    context: 'profile',
    to: profile('genome')
  }, {
    label: 'Protein Explorer',
    visualiser: true,
    icon: SlidersHorizontal,
    context: 'profile',
    to: profile('proteins')
  }]
}, {
  id: 'analyses',
  label: 'Analysis management',
  icon: Play,
  description: 'Configure, launch, and follow an evaluation.',
  items: [{
    label: 'Configure & launch analysis',
    icon: Play,
    context: 'profile',
    to: profile('analyze')
  }, {
    label: 'Analysis history',
    icon: FileBarChart2,
    context: 'profile',
    to: profile('analyses')
  }, {
    label: 'Analysis Overview',
    icon: Activity,
    context: 'analysis',
    to: analysis()
  }, {
    label: 'Research Report',
    icon: FileBarChart2,
    context: 'analysis',
    to: analysis('report')
  }]
}, {
  id: 'evidence',
  label: 'Evidence & insights',
  icon: BookOpen,
  description: 'Trace biological findings to their sources.',
  items: [{
    label: 'Clinical Evidence',
    icon: BookOpen,
    context: 'analysis',
    module: 'clinicalEvidence',
    to: analysis('evidence')
  }, {
    label: 'Mutational Signatures',
    visualiser: true,
    icon: Activity,
    context: 'analysis',
    module: 'signatures',
    to: analysis('signatures')
  }, {
    label: 'Pathway Intelligence',
    icon: Network,
    context: 'analysis',
    module: 'pathways',
    to: analysis('pathways')
  }, {
    label: 'Predictive ML',
    icon: Sparkles,
    context: 'analysis',
    module: 'prediction',
    to: analysis('predictions')
  }, {
    label: 'Cohort Comparison',
    icon: Database,
    context: 'analysis',
    module: 'cohortComparison',
    to: analysis('cohorts')
  }, {
    label: 'PubMed Literature',
    icon: BookOpen,
    context: 'analysis',
    to: analysis('literature')
  }, {
    label: 'Knowledge Graph',
    visualiser: true,
    icon: Network,
    context: 'analysis',
    module: 'knowledgeGraph',
    to: analysis('knowledge-graph')
  }]
}, {
  id: 'lab',
  label: 'Tumour research lab',
  icon: FlaskConical,
  description: 'Explore populations and hypothetical scenarios.',
  items: [{
    label: 'Visualisers',
    icon: Boxes,
    context: 'analysis',
    to: analysis('visualisers')
  }, {
    label: 'Simulator',
    visualiser: true,
    icon: Boxes,
    context: 'analysis',
    to: analysis('simulator')
  }, {
    label: 'Tumour Evolution',
    visualiser: true,
    icon: GitBranch,
    context: 'analysis',
    module: 'clonalEvolution',
    to: analysis('evolution')
  }, {
    label: 'Resistance Radar',
    icon: Radar,
    context: 'analysis',
    module: 'resistanceForecast',
    to: analysis('resistance')
  }, {
    label: 'Simulation Laboratory',
    visualiser: true,
    icon: FlaskConical,
    context: 'analysis',
    module: 'simulation',
    to: analysis('simulator')
  }, {
    label: 'Counterfactual Analysis',
    icon: SlidersHorizontal,
    context: 'analysis',
    to: analysis('counterfactuals')
  }]
}, {
  id: 'references',
  label: 'Reference libraries',
  icon: Database,
  description: 'Explore versioned public research datasets.',
  items: [{
    label: 'Cancer cohorts',
    icon: Database,
    to: '/app/cohorts'
  }, {
    label: 'Drug intelligence',
    icon: FlaskConical,
    to: '/app/drugs'
  }]
}, {
  id: 'account',
  label: 'Account & workspace',
  icon: UserRound,
  description: 'Your identity, access, and service availability.',
  items: [{
    label: 'Research account',
    icon: UserRound,
    to: '/app/settings#research-account',
    anchor: 'research-account'
  }, {
    label: 'Analysis service availability',
    icon: ShieldCheck,
    to: '/app/settings#capabilities',
    anchor: 'capabilities'
  }, {
    label: 'Settings',
    icon: Settings,
    to: '/app/settings'
  }]
}, {
  id: 'resources',
  label: 'Help & resources',
  icon: Globe,
  description: 'Source documentation and a clear starting point.',
  items: [{
    label: 'CIViC documentation',
    icon: BookOpen,
    href: 'https://docs.civicdb.org'
  }, {
    label: 'Import a mutation profile',
    icon: FileUp,
    to: '/app/cases',
    description: 'Open a research case to upload data'
  }, {
    label: 'Research use & interpretation',
    icon: ShieldCheck,
    to: '/app/settings#research-account',
    anchor: 'research-account'
  }]
}];
export function resolveNavigation(item, context = {}) {
  if (item.label === 'Visualisers' && !context.analysisId && context.profileId) {
    return { ...item, to: `/app/profiles/${context.profileId}/visualisers`, hint: null };
  }
  const missing = item.context === 'profile' && !context.profileId ? 'profile' : item.context === 'analysis' && !context.analysisId ? 'analysis' : null;
  const fallback = missing === 'analysis' && context.profileId ? `/app/profiles/${context.profileId}/analyses` : '/app/cases';
  return {
    ...item,
    to: missing ? fallback : typeof item.to === 'function' ? item.to(context) : item.to,
    hint: missing ? `Choose ${missing}` : null
  };
}
export function filterNavigation(query, context = {}, {patientMode=false, scope='all'} = {}) {
  const term = query.trim().toLowerCase();
  return navigationGroups.map(group => ({
    ...group,
    items: group.items.filter(item => !item.visualiser).filter(item => scope !== 'workspace' || !item.context).filter(item => !patientMode||['Dashboard','Research Cases','Profile Overview','Protein Explorer','Visualisers','Analysis Overview','Research Report','Research account','Analysis service availability','Settings','CIViC documentation','Research use & interpretation'].includes(item.label)).filter(item => !term || `${group.label} ${item.label} ${item.description || ''}`.toLowerCase().includes(term)).map(item => resolveNavigation(item, context))
  })).filter(group => group.items.length);
}
