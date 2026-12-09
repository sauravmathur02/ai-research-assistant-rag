export function getFileMeta(name = '') {
  const cleanExt = name.includes('.') ? name.split('.').pop().toLowerCase() : 'txt';
  if (cleanExt === 'pdf') {
    return { ext: 'PDF', iconCls: 'fc-icon-pdf', badgeCls: 'badge-pdf' };
  }
  if (cleanExt === 'docx') {
    return { ext: 'DOCX', iconCls: 'fc-icon-docx', badgeCls: 'badge-docx' };
  }
  if (cleanExt === 'csv' || cleanExt === 'sqlite' || cleanExt === 'db') {
    return { ext: cleanExt.toUpperCase(), iconCls: 'fc-icon-sql', badgeCls: 'badge-sql' };
  }
  return { ext: 'TXT', iconCls: 'fc-icon-txt', badgeCls: 'badge-txt' };
}

export function getSimilarityClass(similarity = 0) {
  if (similarity >= 75) return 'sim-h';
  if (similarity >= 45) return 'sim-m';
  return 'sim-l';
}

export function formatBytes(bytes = 0) {
  if (!bytes) return '';
  return `${(bytes / 1024).toFixed(1)} KB`;
}
