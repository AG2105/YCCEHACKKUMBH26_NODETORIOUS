import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Archive, ArrowRight, Dna, FileUp, FolderOpen, Pencil } from 'lucide-react';
import ResearchWorkflow from '../../components/navigation/ResearchWorkflow';
import { Badge, Button, Empty } from '../../components/ui';
import { ApiErrorState, PageLoading, ResourceNotFound, SkeletonBlock } from '../../components/common/StateViews';
import CaseEditModal from '../../features/cases/CaseEditModal';
import CaseArchiveModal from '../../features/cases/CaseArchiveModal';
import { useCaseProfilesQuery, useCaseQuery } from '../../lib/query/hooks';
import CaseResearchBoard from './CaseResearchBoard';

export default function CaseDetailPage() {
  const { caseId } = useParams();
  const caseQuery = useCaseQuery(caseId);
  const profilesQuery = useCaseProfilesQuery(caseId);
  const [editing, setEditing] = useState(false);
  const [archiving, setArchiving] = useState(false);

  useEffect(() => {
    document.title = caseQuery.data
      ? `${caseQuery.data.displayLabel} · Helix`
      : 'Research Case · Helix';
  }, [caseQuery.data]);

  if (caseQuery.isLoading) {
    return <PageLoading message="Loading research case…" />;
  }

  if (caseQuery.isError) {
    if (caseQuery.error?.status === 404) {
      return (
        <ResourceNotFound
          title="Research case not found"
          description="This case does not exist or belongs to another account."
        />
      );
    }
    return <ApiErrorState error={caseQuery.error} onRetry={() => caseQuery.refetch()} />;
  }

  const c = caseQuery.data;
  if (!c) return <ResourceNotFound title="Research case not found" />;
  const profiles = profilesQuery.data?.items || [];
  const isArchived = c.status === 'ARCHIVED';

  return (
    <div className="page-stack" key={caseId}>
      <div className="page-title">
        <div>
          <div className="eyebrow">RESEARCH CASE</div>
          <h1>{c.displayLabel}</h1>
          <p>
            {c.cancerType || 'Cancer context not specified'} ·{' '}
            <Badge tone={isArchived ? 'neutral' : 'green'}>{c.status || 'Unknown'}</Badge>
          </p>
        </div>
        <div className="page-actions">
          <Button className="button-outline" onClick={() => setEditing(true)}>
            <Pencil size={15} /> Edit case
          </Button>
          {!isArchived && (
            <Button className="button-outline" onClick={() => setArchiving(true)}>
              <Archive size={15} /> Archive case
            </Button>
          )}
          {!isArchived ? (
            <Link to={`/app/cases/${caseId}/upload`} className="button">
              <FileUp size={16} /> Upload mutation profile
            </Link>
          ) : (
            <Button disabled title="Archived cases cannot accept new genomic imports">
              <FileUp size={16} /> Imports locked (Archived)
            </Button>
          )}
        </div>
      </div>

      <ResearchWorkflow current="case" caseId={caseId}/>
      {profilesQuery.isSuccess && <CaseResearchBoard profiles={profiles} isArchived={isArchived} />}
      <div className="case-next-step"><strong>{profilesQuery.isLoading?'Loading mutation profiles…':profiles.length?'Next: Open a mutation profile':'Next: Import your mutation data'}</strong><span>{profiles.length?'Choose a profile below to review its data or start an analysis.':'Upload a MAF or VCF file to create the first profile in this case.'}</span></div>

      <section className="panel cases-panel">
        <div className="panel-title">
          <div>
            <h2>
              Mutation profiles <span className="count-pill">{profiles.length}</span>
            </h2>
            <p>Open a profile to review mutations and run an analysis.</p>
          </div>
          {!isArchived && (
            <Link to={`/app/cases/${caseId}/upload`} className="source-link">
              Import profile <ArrowRight size={14} />
            </Link>
          )}
        </div>

        {profilesQuery.isLoading ? (
          <SkeletonBlock rows={3} />
        ) : profilesQuery.isError ? (
          <ApiErrorState error={profilesQuery.error} onRetry={() => profilesQuery.refetch()} />
        ) : !profiles.length ? (
          <Empty icon={FolderOpen} title="No profiles imported yet">
            {isArchived
              ? 'This case is archived and has no persisted profiles.'
              : 'Upload a MAF, VCF, or VCF.GZ file to inspect, normalize, and persist a mutation profile.'}
          </Empty>
        ) : (
          <div className="table-scroll">
            <table className="case-table">
              <thead>
                <tr>
                  <th>MUTATION PROFILE</th>
                  <th>MUTATIONS</th>
                  <th>BUILD</th>
                  <th>CREATED</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {profiles.map(p => (
                  <tr key={p.profileId}>
                    <td>
                      <Link to={`/app/profiles/${p.profileId}`} className="case-name">
                        <span className="case-folder">
                          <Dna size={17} />
                        </span>
                        <span>
                          {p.displayLabel||p.sampleMetadata?.[0]?.sampleId||`Profile ${p.profileId.slice(-6)}`}
                          <small title={p.profileId}>Imported {new Date(p.createdAt).toLocaleDateString()}</small>
                        </span>
                      </Link>
                    </td>
                    <td>{p.mutationCount}</td>
                    <td>
                      <Badge>{p.genomeBuild || 'Unspecified'}</Badge>
                    </td>
                    <td>{new Date(p.createdAt).toLocaleDateString()}</td>
                    <td>
                      <Link to={`/app/profiles/${p.profileId}`} className="button button-outline button-small">
                        Open profile <ArrowRight size={14} />
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <details className="panel compact-panel case-details"><summary>Case details</summary>
        <div className="eyebrow">CASE METADATA</div>
        <dl className="meta-grid">
          <div>
            <dt>Case identifier</dt>
            <dd>
              <code>{c.caseId}</code>
            </dd>
          </div>
          <div>
            <dt>Cancer context</dt>
            <dd>{c.cancerType || 'Not specified'}</dd>
          </div>
          <div>
            <dt>Created</dt>
            <dd>{new Date(c.createdAt).toLocaleString()}</dd>
          </div>
          <div>
            <dt>Last updated</dt>
            <dd>{c.updatedAt ? new Date(c.updatedAt).toLocaleString() : '—'}</dd>
          </div>
          <div>
            <dt>Persisted profiles</dt>
            <dd>{typeof c.profileCount === 'number' ? c.profileCount : profiles.length}</dd>
          </div>
        </dl>
        {c.researchNotes && (
          <div className="case-notes-block">
            <div className="eyebrow">RESEARCH NOTES</div>
            <p className="notes-text">{c.researchNotes}</p>
          </div>
        )}
      </details>

      {editing && <CaseEditModal researchCase={c} onClose={() => setEditing(false)} />}
      {archiving && <CaseArchiveModal researchCase={c} onClose={() => setArchiving(false)} />}
    </div>
  );
}
