import React from 'react';
import type { KurdishToken } from '../types/quran';
import { splitShaddaSegments } from '../utils/kurdishPhonetics';

export const KurdishRichText: React.FC<{ tokens: KurdishToken[] }> = ({ tokens }) => {
  return (
    <>
      {tokens.map((tok, i) => {
        const segs = splitShaddaSegments(tok.t);
        const content = segs.map((seg, j) =>
          seg.isShadda ? (
            <span key={j} className="sd">
              {seg.text}
            </span>
          ) : (
            <React.Fragment key={j}>{seg.text}</React.Fragment>
          )
        );
        return tok.c ? (
          <span key={i} className={tok.c}>
            {content}
          </span>
        ) : (
          <React.Fragment key={i}>{content}</React.Fragment>
        );
      })}
    </>
  );
};
