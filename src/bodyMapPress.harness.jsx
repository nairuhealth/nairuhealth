import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { MEMBERS, MemberDetail, ScrollAndVoice, VoiceModal, bindAppScrollListeners } from "./App.jsx";

function Harness() {
  const [width, setWidth] = useState(520);
  const [height, setHeight] = useState(780);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [productionVoice, setProductionVoice] = useState(false);
  const voiceReturnRef = useRef(null);
  useEffect(() => bindAppScrollListeners(), []);
  window.__setMapWidth = setWidth;
  window.__setStageHeight = setHeight;
  window.__closeVoice = () => {
    setVoiceOpen(false);
    setProductionVoice(false);
  };
  const member = MEMBERS.find((item) => item.id === "appa");
  return (
    <div id="stage" style={{ width, height }}>
      <ScrollAndVoice
        className="nh-app-scroll h-full overflow-y-auto"
        scrollKey="member"
        onVoice={(event) => {
          window.__voiceOpens = (window.__voiceOpens || 0) + 1;
          if (window.__productionVoice) {
            voiceReturnRef.current = event?.currentTarget instanceof HTMLElement
              ? event.currentTarget
              : document.querySelector('button[aria-label="Voice assistant"]');
            setProductionVoice(true);
            return;
          }
          setVoiceOpen(true);
        }}
      >
        <MemberDetail member={member} onBack={() => {}} goRecords={() => {}} />
        <div style={{ height: 900 }} />
      </ScrollAndVoice>
      {voiceOpen ? (
        <div role="dialog" aria-label="Voice dialog" style={{ position: "fixed", inset: 0, pointerEvents: "none", zIndex: 20 }}>
          <button type="button" aria-label="Close voice" style={{ pointerEvents: "auto" }} onClick={() => setVoiceOpen(false)}>Close</button>
        </div>
      ) : null}
      {productionVoice ? <VoiceModal onClose={() => setProductionVoice(false)} returnFocus={voiceReturnRef.current} /> : null}
    </div>
  );
}

createRoot(document.getElementById("root")).render(<Harness />);
