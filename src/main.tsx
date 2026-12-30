import { isKaifeng } from './lib/view-navigation';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

const root = createRoot(document.getElementById('root')!);
if (location.search === '?studio') {
  document.title = 'RustGIS Studio';
  void import('./studio/Studio').then(async ({ Studio, receiveSelection }) => {
    const selection = await receiveSelection();
    const close = () => {
      root.unmount(); // Remove the unload guard after an explicit discard confirmation.
      location.replace(location.pathname);
    };
    root.render(<Studio view="" selection={selection} close={close} />);
  });
} else if (isKaifeng(location.search)) {
  document.title = 'Beneath Kaifeng · China and the rivers that shaped power';
  document.body.style.background = '#101917';
  if (!new URLSearchParams(location.search).has('chapter')) {
    const preload = document.createElement('link');
    preload.rel = 'preload';
    preload.as = 'image';
    preload.fetchPriority = 'high';
    preload.href = import.meta.env.BASE_URL + 'beneath-kaifeng/stills/street.webp';
    document.head.appendChild(preload);
  }
  void import('./specials/beneath-kaifeng/Player').then(({ Player }) => {
    root.render(
      <StrictMode>
        <Player />
      </StrictMode>,
    );
  });
} else {
  void import('./App').then(({ App }) => {
    root.render(
      <StrictMode>
        <App />
      </StrictMode>,
    );
  });
}
