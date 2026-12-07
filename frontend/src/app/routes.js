import { useEffect, useState } from 'react';

// Hash routing: deep links and the back button work on static hosting with no rewrite rules.
function currentPath() {
  return window.location.hash.replace(/^#/, '') || '/';
}

export function useHashRoute() {
  const [path, setPath] = useState(currentPath);
  useEffect(() => {
    const onChange = () => setPath(currentPath());
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return path;
}

export function navigate(path) {
  if (currentPath() !== path) window.location.hash = path;
}

export const href = (path) => `#${path}`;
