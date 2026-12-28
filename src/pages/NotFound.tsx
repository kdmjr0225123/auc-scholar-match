import { useEffect } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { GraduationCap } from 'lucide-react';
import '@/styles/elevaid.css';

const NotFound = () => {
  const location = useLocation();

  useEffect(() => {
    console.error('404 Error: User attempted to access non-existent route:', location.pathname);
  }, [location.pathname]);

  return (
    <div className="ev-reset ev-shell-light ev-message">
      <Link className="ev-logo ev-logo-ink" to="/">
        <span className="ev-logo-mark"><GraduationCap size={16} strokeWidth={2.25} /></span>
        <span>Elevaid</span>
      </Link>
      <h1>We can't find that page.</h1>
      <p>The link may be old or mistyped.</p>
      <Link className="ev-btn ev-btn-dark" to="/">Go to the home page</Link>
    </div>
  );
};

export default NotFound;
