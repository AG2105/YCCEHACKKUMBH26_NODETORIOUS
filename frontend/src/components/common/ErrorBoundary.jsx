import { Component } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { Button } from '../ui';

export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  render() {
    if (this.state.error) {
      return (
        <div className="panel state-panel" role="alert">
          <div className="empty-icon state-icon-warn">
            <AlertTriangle size={24} />
          </div>
          <h2>Something went wrong in this view</h2>
          <p>{this.state.error.message || 'An unexpected rendering error occurred.'}</p>
          <div className="state-actions">
            <Button onClick={() => this.setState({ error: null })}>
              <RotateCcw size={15} /> Try again
            </Button>
            <Link to="/app" className="button button-outline" onClick={() => this.setState({ error: null })}>
              Return to workspace
            </Link>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
