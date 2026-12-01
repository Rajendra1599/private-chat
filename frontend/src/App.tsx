import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { OwnerDashboard } from './pages/OwnerDashboard';
import { RecipientInvitePage } from './pages/RecipientInvitePage';

export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<OwnerDashboard />} />
        <Route path="/invite/:token" element={<RecipientInvitePage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}

export default App;
