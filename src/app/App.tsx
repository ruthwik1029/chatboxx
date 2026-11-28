import { BrowserRouter } from 'react-router-dom';
import { AuthProvider } from './providers/AuthProvider';
import { BrandingProvider } from './providers/BrandingProvider';
import { ThemeProvider } from './providers/ThemeProvider';
import { AppRouter } from './router';

export function App() {
  return (
    <BrowserRouter>
      <BrandingProvider>
        <ThemeProvider>
          <AuthProvider>
            <AppRouter />
          </AuthProvider>
        </ThemeProvider>
      </BrandingProvider>
    </BrowserRouter>
  );
}

export default App;

