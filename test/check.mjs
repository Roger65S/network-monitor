let right = 0, wrong = 0;
export function check(what, ok, got) { if (ok) right++; else wrong++; console.log(`${ok ? 'ok   ' : 'WRONG'} ${what}${ok || got === undefined ? '' : ': ' + JSON.stringify(got)}`); }
export function finish() { console.log(wrong ? `${wrong} WRONG, ${right} right\n` : `all ${right} right\n`); process.exitCode = wrong ? 1 : 0; }
