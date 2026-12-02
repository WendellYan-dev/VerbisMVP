import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { ConsultaPage } from "./pages/ConsultaPage";
import { HistoricoConsultasPage } from "./pages/HistoricoConsultasPage";
import { PacienteDocumentoPage } from "./pages/PacienteDocumentoPage";

export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<ConsultaPage />} />
        <Route path="/consulta" element={<ConsultaPage />} />
        <Route path="/consulta/:uuid" element={<ConsultaPage />} />
        <Route path="/historico" element={<HistoricoConsultasPage />} />
        <Route path="/paciente/:uuid" element={<PacienteDocumentoPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}

export default App;
