const svg = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
export const icons = {
  new: svg('<ellipse cx="9.5" cy="9" rx="6" ry="4" fill="currentColor"/><path d="M8.6 14.9c.9 1.6 3.2 2.7 5.9 2.7 3.6 0 6.5-1.9 6.5-4.3 0-1.700-1.400-3.100-3.500-3.800"/>'),
  save: svg('<path d="M4.500 4.500h12l3 3v12h-15z"/><path d="M8 4.500v5h7v-5M8 19.500v-6h8v6"/>'),
  undo: svg('<path d="M8.500 5 4.500 9l4 4"/><path d="M4.500 9h9a5.500 5.500 0 0 1 0 11H9"/>'),
  resume: svg('<path d="M8 5.500v13l10.500-6.500z"/>'),
  hint: svg('<path d="M9 17.500h6M10 20.500h4"/><path d="M12 3.500a6 6 0 0 0-3.600 10.800c.6.500.9 1.200.9 1.900v.3h5.400v-.3c0-.7.3-1.400.9-1.900A6 6 0 0 0 12 3.500z"/>'),
  judge: svg('<path d="M4 4v16h16"/><path d="m7 15 3.500-4.500 3 2.500L19 6.500"/>'),
  resign: svg('<path d="M6 21V4"/><path d="M6 4.500c4-2 7 2 12 0v8c-5 2-8-2-12 0"/>'),
  settings: svg('<path d="M4 7h9M17 7h3M4 12h3M11 12h9M4 17h7M15 17h5"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="13" cy="17" r="2"/>'),
  exit: svg('<path d="M13 4.500H5.500v15H13"/><path d="M10 12h10M16.500 8.500 20 12l-3.500 3.500"/>'),
  camera: svg('<path d="M4 12a8 8 0 1 0 2.600-5.900"/><path d="M6.500 2.500v4h4"/><circle cx="12" cy="12" r="2"/>'),
  first: svg('<path d="M6 5v14M18 5.500v13L9 12z"/>'),
  prev: svg('<path d="M16 5.500v13L7 12z"/>'),
  next: svg('<path d="M8 5.500v13l9-6.500z"/>'),
  last: svg('<path d="M18 5v14M6 5.500v13l9-6.500z"/>'),
};
