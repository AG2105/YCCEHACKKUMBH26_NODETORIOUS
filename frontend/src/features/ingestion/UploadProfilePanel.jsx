import { useState, useRef } from 'react';
import { ArrowRight, FileUp, UploadCloud } from 'lucide-react';
import { Button } from '../../components/ui';

export default function UploadProfilePanel({ onUpload, busy = false, uploading = false }) {
  const [file, setFile] = useState(null);
  const [build, setBuild] = useState('GRCh38');
  const [sample, setSample] = useState('');
  const [error, setError] = useState('');
  const [drag, setDrag] = useState(false);
  const input = useRef(null);

  function select(f) {
    if (!f) return;
    if (!/\.(maf(?:\.gz)?|vcf|vcf\.gz)$/i.test(f.name)) {
      setError('Choose a .maf, .maf.gz, .vcf or .vcf.gz mutation file.');
      return;
    }
    if (f.size > 32 * 1024 * 1024) {
      setError('Choose a file smaller than 32 MiB.');
      return;
    }
    setError('');
    setFile(f);
  }

  return (
    <div className="panel upload-panel">
      <div className="panel-title">
        <h3>Bring your data.</h3>
        <FileUp size={19} />
      </div>
      <p>Start with a permitted mutation profile.</p>
      <div
        role="button"
        tabIndex={busy ? -1 : 0}
        aria-disabled={busy}
        className={`dropzone ${drag ? 'dragging' : ''}`}
        onClick={() => !busy && input.current.click()}
        onKeyDown={e => {
          if (!busy && ['Enter', ' '].includes(e.key)) {
            e.preventDefault();
            input.current.click();
          }
        }}
        onDragOver={e => {
          e.preventDefault();
          if (!busy) setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={e => {
          e.preventDefault();
          setDrag(false);
          if (!busy) select(e.dataTransfer.files[0]);
        }}
      >
        <UploadCloud size={28} />
        <strong>{file ? file.name : 'Drop a mutation file here'}</strong>
        <span>{file ? `${(file.size / 1024).toFixed(1)} KB · Click to change` : 'or click to browse your files'}</span>
        <small>MAF · VCF · VCF.GZ / up to 32 MiB</small>
      </div>
      <input ref={input} type="file" accept=".maf,.vcf,.gz" hidden onChange={e => select(e.target.files[0])} />
      <div className="upload-options">
        <label>
          Reference genome
          <select value={build} disabled={busy} onChange={e => setBuild(e.target.value)}>
            <option>GRCh38</option>
            <option>GRCh37</option>
          </select>
        </label>
        <label>
          Sample ID <span>(if multiple)</span>
          <input value={sample} disabled={busy} onChange={e => setSample(e.target.value)} placeholder="Optional" />
        </label>
      </div>
      {error && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}
      <Button
        className="button-outline"
        disabled={!file || busy}
        loading={uploading}
        onClick={() => onUpload(file, build, sample)}
      >
        Import profile <ArrowRight size={16} />
      </Button>
    </div>
  );
}
