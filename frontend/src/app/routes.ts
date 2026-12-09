import { useEffect, useState } from 'react';

// Hash routing: deep links and the back button work on static hosting with no rewrite rules.
function currentPath(): string {
  return window.location.hash.replace(/^#/, '') || '/';
}

export function useHashRoute(): string {
  const [path, setPath] = useState(currentPath);
  useEffect(() => {
    const onChange = () => setPath(currentPath());
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return path;
}

export function navigate(path: string): void {
  if (currentPath() !== path) window.location.hash = path;
}

export const href = (path: string): string => `#${path}`;
