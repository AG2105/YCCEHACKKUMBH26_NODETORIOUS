import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { FolderSearch } from 'lucide-react';
import { Brand } from '../components/ui';

export default function NotFoundPage() {
  useEffect(() => {
    document.title = 'Page Not Found · Helix';
  }, []);

  return (
    <div className="boot-screen">
      <Brand />
      <div className="panel state-panel">
        <div className="empty-icon">
          <FolderSearch size={24} />
        </div>
        <h1>Page not found</h1>
        <p>The requested route does not exist in Helix.</p>
        <div className="state-actions">
          <Link to="/app" className="button">
            Open workspace
          </Link>
          <Link to="/" className="button button-outline">
            Back to home
          </Link>
        </div>
      </div>
    </div>
  );
}
