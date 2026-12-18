import ResearchLibrary from '../ResearchLibrary';
export default function ReferenceLibraryPage({kind}) {
 const title=kind==='cohorts'?'Cancer cohorts':'Drug intelligence';
 return <div className="page-stack"><div className="page-title"><div><div className="eyebrow">PUBLIC REFERENCE DATA</div><h1>{title}</h1><p>Explore versioned reference data with its original context and provenance.</p></div></div><ResearchLibrary key={kind} kind={kind}/></div>;
}
