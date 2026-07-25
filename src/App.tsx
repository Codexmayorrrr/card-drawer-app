import { useState } from 'react';
import { CardTilt } from './components/card-tilt';
import { CardFreezeEffect } from './components/card-freeze-effect';
import { SnowIcon, Sun03Icon, Copy01Icon } from 'hugeicons-react';

type CardTheme = 'purple' | 'grey' | 'blue' | 'slate';
type CardStatus = 'active' | 'frozen';

export default function App() {
  const [status, setStatus] = useState<CardStatus>('active');
  const [theme, setTheme] = useState<CardTheme>('purple');
  const [copyText, setCopyText] = useState('Copy prompt');

  const toggleFreeze = () => {
    setStatus((prev) => (prev === 'active' ? 'frozen' : 'active'));
  };

  const handleCopy = () => {
    navigator.clipboard.writeText('Hyper-realistic WebGL card freeze effect with hammer ice-breaking');
    setCopyText('Copied!');
    setTimeout(() => setCopyText('Copy prompt'), 2000);
  };

  const getThemeClass = (t: CardTheme) => {
    switch (t) {
      case 'purple': return 'theme-purple';
      case 'grey': return 'theme-grey';
      case 'blue': return 'theme-blue';
      case 'slate': return 'theme-slate';
    }
  };

  const getThemeGradient = (t: CardTheme) => {
    switch (t) {
      case 'purple': return 'linear-gradient(135deg, #4d238c 0%, #2f0f61 100%)';
      case 'grey': return 'linear-gradient(135deg, #7c858e 0%, #525a61 100%)';
      case 'blue': return 'linear-gradient(135deg, #0e345e 0%, #061e38 100%)';
      case 'slate': return 'linear-gradient(135deg, #22272e 0%, #15181c 100%)';
    }
  };

  return (
    <div className="visualizer-container">
      {/* 1. Theme Selector Dots */}
      <div className="theme-selector">
        <div 
          className={`theme-dot ${theme === 'purple' ? 'active' : ''}`}
          style={{ backgroundColor: '#4d238c' }}
          onClick={() => setTheme('purple')}
        />
        <div 
          className={`theme-dot ${theme === 'grey' ? 'active' : ''}`}
          style={{ backgroundColor: '#7c858e' }}
          onClick={() => setTheme('grey')}
        />
        <div 
          className={`theme-dot ${theme === 'blue' ? 'active' : ''}`}
          style={{ backgroundColor: '#0e345e' }}
          onClick={() => setTheme('blue')}
        />
        <div 
          className={`theme-dot ${theme === 'slate' ? 'active' : ''}`}
          style={{ backgroundColor: '#22272e' }}
          onClick={() => setTheme('slate')}
        />
      </div>

      {/* 2. 3D Card Tilt and Freeze Visualizer */}
      <CardTilt frozen={status === 'frozen'}>
        <div className="card-container">
          <CardFreezeEffect
            frozen={status === 'frozen'}
            refreshKey={theme}
            onShatter={() => setStatus('active')}
          />

          <div 
            className={`card-face ${getThemeClass(theme)}`}
            style={{ background: getThemeGradient(theme), color: '#ffffff' }}
          >
            {/* Top Row: Chip on the right */}
            <div style={{ display: 'flex', justifyContent: 'flex-end', width: '100%' }}>
              <div className="card-chip">
                <div className="card-chip-lines" />
              </div>
            </div>

            {/* Middle Row: Card Number */}
            <div className="card-number">
              •••• •••• •••• 1234
            </div>

            {/* Bottom Row: Info on left, Brand on right */}
            <div className="card-info">
              <div style={{ display: 'flex', gap: '1.5rem' }}>
                <div>
                  <div className="card-label">EXP</div>
                  <div className="card-value" style={{ fontFamily: 'Share Tech Mono', letterSpacing: '0.5px' }}>
                    ••/••
                  </div>
                </div>
                <div>
                  <div className="card-label">CVV</div>
                  <div className="card-value" style={{ fontFamily: 'Share Tech Mono', letterSpacing: '0.5px' }}>
                    •••
                  </div>
                </div>
              </div>
              <div className="card-visa">
                VISA
              </div>
            </div>
          </div>
        </div>
      </CardTilt>

      {/* 3. Control Button Pill Group */}
      <div className="btn-group">
        <button className="btn-pill" onClick={toggleFreeze}>
          {status === 'frozen' ? (
            <>
              <Sun03Icon size={16} color="#5f6368" /> Unfreeze
            </>
          ) : (
            <>
              <SnowIcon size={16} color="#5f6368" /> Freeze
            </>
          )}
        </button>

        <button className="btn-pill" onClick={handleCopy}>
          <Copy01Icon size={16} color="#5f6368" /> {copyText}
        </button>
      </div>
    </div>
  );
}
