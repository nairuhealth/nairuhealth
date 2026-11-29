import { useState } from "react";
import { createRoot } from "react-dom/client";
import { MEMBERS, MemberDetail, ScrollAndVoice } from "./App.jsx";

function Harness() {
  const [width, setWidth] = useState(520);
  window.__setMapWidth = setWidth;
  const member = MEMBERS.find((item) => item.id === "appa");
  return (
    <div id="stage" style={{ width, height: 780 }}>
      <ScrollAndVoice className="nh-app-scroll h-full overflow-y-auto" scrollKey="member" onVoice={() => { window.__voiceOpens = (window.__voiceOpens || 0) + 1; }}>
        <MemberDetail member={member} onBack={() => {}} goRecords={() => {}} />
        <div style={{ height: 900 }} />
      </ScrollAndVoice>
    </div>
  );
}

createRoot(document.getElementById("root")).render(<Harness />);
