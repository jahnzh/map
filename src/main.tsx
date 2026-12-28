import { isKaifeng } from './lib/view-navigation';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

const root = createRoot(document.getElementById('root')!);
if (isKaifeng(location.search)) {
  document.title = 'Beneath Kaifeng · China and the rivers that shaped power';
  document.body.style.background = '#101917';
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
