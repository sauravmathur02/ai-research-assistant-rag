import { useState } from 'react';
import { Minus, Plus } from 'lucide-react';
import { LANDING_FAQS } from '../../content/projectFacts';

export default function FaqAccordion() {
  const [openIdx, setOpenIdx] = useState(0);

  return (
    <section className="lp-section lp-faq-sec" aria-label="Frequently asked questions">
      <div className="lp-faq-head">
        <h2>Want to learn more?</h2>
        <p className="muted">Frequently asked questions</p>
      </div>

      <div className="lp-faq-list">
        {LANDING_FAQS.map((item, idx) => {
          const isOpen = openIdx === idx;
          return (
            <div key={item.q} className={`lp-faq-item ${isOpen ? 'open' : ''}`}>
              <button
                type="button"
                className="lp-faq-q"
                aria-expanded={isOpen}
                onClick={() => setOpenIdx(isOpen ? -1 : idx)}
              >
                <span>{item.q}</span>
                <span className="lp-faq-ico" aria-hidden="true">
                  {isOpen ? <Minus size={16} /> : <Plus size={16} />}
                </span>
              </button>
              {isOpen && <div className="lp-faq-a">{item.a}</div>}
            </div>
          );
        })}
      </div>
    </section>
  );
}
