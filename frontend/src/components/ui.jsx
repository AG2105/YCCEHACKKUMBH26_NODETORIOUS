import { Activity, ArrowUpRight, Dna, LoaderCircle, X, AlertCircle } from 'lucide-react';
import { Link } from 'react-router-dom';
export function Brand({ light = false, compact = false }) {
  return <Link to="/" className={`brand ${light ? 'brand-light' : ''}`} aria-label="Helix home"><span className="brand-mark"><Dna size={23} strokeWidth={1.8} /></span>{!compact && <>helix<span className="brand-dot">.</span></>}</Link>;
}
export function Button({ children, loading, className = '', ...props }) {
  return <button className={`button ${className}`} disabled={loading || props.disabled} {...props}>{loading && <LoaderCircle className="spin" size={16} />}{children}</button>;
}
export function ErrorNotice({ error, onDismiss }) {
  if (!error) return null;
  return <div className="error-notice" role="alert"><AlertCircle size={18} /><span>{typeof error === 'string' ? error : error.message}</span>{onDismiss && <button aria-label="Dismiss error" onClick={onDismiss}><X size={16} /></button>}</div>;
}
export function Badge({ children, tone = 'neutral' }) { return <span className={`badge badge-${tone}`}>{children}</span>; }
export function Empty({ icon: Icon = Activity, title, children }) {
  return <div className="empty-state"><div className="empty-icon"><Icon size={25} /></div><h3>{title}</h3><p>{children}</p></div>;
}
export function SourceLink({ href, children }) {
  let safe; try { const u = new URL(href); if (['https:', 'http:'].includes(u.protocol)) safe = u.href; } catch { /* Invalid links aren't clickable. */ }
  return safe ? <a className="source-link" href={safe} target="_blank" rel="noopener noreferrer">{children}<ArrowUpRight size={14} /></a> : <span>{children}</span>;
}
export function HelixArt({ small = false }) {
  const points = Array.from({ length: 37 }, (_, i) => { const phase = i * .26; return { x: 160 + Math.sin(phase) * 85, y: 20 + i * 11, z: Math.cos(phase) }; });
  return <div className={`helix-art ${small ? 'helix-small' : ''}`} aria-hidden="true"><div className="orbit orbit-one" /><div className="orbit orbit-two" /><svg viewBox="0 0 320 450" fill="none"><defs><linearGradient id={small ? 'dna-small' : 'dna'} x1="0" y1="0" x2="320" y2="450" gradientUnits="userSpaceOnUse"><stop stopColor="#c1e0ff"/><stop offset=".5" stopColor="#a0b4c9"/><stop offset="1" stopColor="#4d6986"/></linearGradient></defs>{points.map((p,i) => <g key={i} opacity={.45 + (p.z + 1) * .22}><line x1={p.x} y1={p.y} x2={320-p.x} y2={p.y+8} stroke="#b9cbdd" strokeWidth="2"/>{[p.x,320-p.x].map((x,j)=><circle key={j} cx={x} cy={p.y+j*8} r={4+(j===0?p.z:-p.z)*1.5} fill={i%5===0?'#8ac1f9':`url(#${small?'dna-small':'dna'})`}/>)}</g>)}<path d={`M ${points.map(p=>`${p.x} ${p.y}`).join(' L ')}`} stroke="#bbcfe3" strokeWidth="2"/><path d={`M ${points.map(p=>`${320-p.x} ${p.y+8}`).join(' L ')}`} stroke="#8699ac" strokeWidth="2"/></svg></div>;
}
