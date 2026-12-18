import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { ChevronDown } from 'lucide-react';
export default function RecordNavigation({
  label,
  primary,
  groups,
  action
}) {
  const location = useLocation(),
    navigate = useNavigate();
  const selected = groups.flatMap(group => group.items).some(item => item.to === location.pathname) ? location.pathname : '';
  return <div className="record-navigation"><nav className="subnav" aria-label={label}>{primary.map((item, index) => <NavLink key={item.to} to={item.to} end={index === 0}>{item.label}</NavLink>)}</nav><div className="record-navigation-actions">{groups.length>0&&<label className={`record-tools ${selected ? 'record-tools-selected' : ''}`}><select aria-label={`More ${label === 'Profile sections' ? 'profile' : 'analysis'} tools`} value={selected} onChange={event => {
          if (event.target.value) navigate(event.target.value);
        }}><option value="">More tools</option>{groups.map(group => <optgroup key={group.label} label={group.label}>{group.items.map(item => <option key={item.to} value={item.to}>{item.label}</option>)}</optgroup>)}</select><ChevronDown size={12} /></label>}{action && <Link className="button button-small" to={action.to}>{action.label}</Link>}</div></div>;
}
