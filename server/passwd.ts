// Manage the library's two accounts from the command line.
//   library-passwd <name>            create the account, or change its password (asks for it twice)
//   library-passwd --list            show the accounts
//   library-passwd --delete <name>   remove an account and sign it out
// Without a terminal (e.g. `echo pw | docker compose exec -T ...`) the password is read from the first line of stdin.
import { AuthError, deleteUser, listUsers, MAX_USERS, normName, setPassword } from './auth.ts';

function ask(prompt: string): Promise<string> {
  const { stdin, stdout } = process;
  if (!stdin.isTTY) {
    return new Promise(resolve => {
      let buf = '';
      stdin.setEncoding('utf8');
      stdin.on('data', d => { buf += d; });
      stdin.on('end', () => resolve(buf.split(/\r?\n/)[0]));
    });
  }
  return new Promise((resolve, reject) => {
    stdout.write(prompt);
    stdin.setRawMode(true); stdin.resume(); stdin.setEncoding('utf8');
    let pw = '';
    const onData = (s: string) => {
      for (const ch of s) {
        if (ch === '\r' || ch === '\n') { done(); resolve(pw); return; }
        if (ch === '\u0003') { done(); reject(new Error('cancelled')); return; }
        if (ch === '\u007f' || ch === '\b') pw = pw.slice(0, -1); else if (ch >= ' ') pw += ch;
      }
    };
    const done = () => { stdin.off('data', onData); stdin.setRawMode(false); stdin.pause(); stdout.write('\n'); };
    stdin.on('data', onData);
  });
}

async function main() {
  const [cmd, arg] = process.argv.slice(2);
  if (!cmd || cmd === '-h' || cmd === '--help') {
    console.log(`Usage:\n  library-passwd <name>            create the account or change its password\n  library-passwd --list            list accounts (at most ${MAX_USERS})\n  library-passwd --delete <name>   remove an account`);
    return;
  }
  if (cmd === '--list') {
    const users = listUsers();
    console.log(users.length ? users.map(u => `${u.name}\t(password set ${u.updated_at.slice(0, 10)})`).join('\n') : 'No accounts yet.');
    return;
  }
  if (cmd === '--delete') {
    if (!arg) throw new AuthError('Which account? library-passwd --delete <name>');
    console.log(deleteUser(arg) ? `Removed ${normName(arg)}.` : `There is no account called ${normName(arg)}.`);
    return;
  }
  const pw = await ask(`New password for ${normName(cmd)}: `);
  if (process.stdin.isTTY && pw !== await ask('Again: ')) throw new AuthError('The two passwords differ. Nothing was changed.');
  const r = await setPassword(cmd, pw);
  console.log(r === 'created' ? `Created ${normName(cmd)}.` : `Changed the password for ${normName(cmd)}; their open sessions were signed out.`);
}

main().catch(e => {
  console.error(e instanceof AuthError || e.message === 'cancelled' ? e.message : e);
  process.exit(1);
});
