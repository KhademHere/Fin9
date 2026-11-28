/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import './design/styles.css';
import { UploadData } from './components/UploadData';

export default function App() {
  return (
    <main
      style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '32px 24px',
        background: 'var(--surface-canvas)',
        color: 'var(--text-primary)',
      }}
    >
      <section style={{ width: '100%', maxWidth: '640px' }}>
        <UploadData />
      </section>
    </main>
  );
}
