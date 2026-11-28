import { useState } from "react";
import { createRoot } from "react-dom/client";
import { MEMBERS, MemberDetail, ScrollAndVoice } from "./App.jsx";

function Harness() {
  const [width, setWidth] = useState(520);
  window.__setMapWidth = setWidth;
  const member = MEMBERS.find((item) => item.id === "appa");
  return (
    <div id="stage" style={{ width, height: 780 }}>
      <ScrollAndVoice scrollKey="member" onVoice={() => {}}>
        <MemberDetail member={member} onBack={() => {}} goRecords={() => {}} />
      </ScrollAndVoice>
    </div>
  );
}

createRoot(document.getElementById("root")).render(<Harness />);
