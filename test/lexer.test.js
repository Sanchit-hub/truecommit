import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tokenize, tokenizeFile, familyOf } from '../src/lexer.js';

const kinds = (toks) => toks.map((t) => `${t.k}:${t.v}`);
const code = (toks) => toks.filter((t) => t.k === 'c').map((t) => t.v).join(' ');
const comments = (toks) => toks.filter((t) => t.k === 'm').map((t) => t.v);

test('JS: line and block comments are comments', () => {
  const t = tokenize('a = 1; // one\n/* two\nlines */ b = 2;', 'js');
  assert.deepEqual(comments(t), ['// one', '/* two\nlines */']);
  assert.equal(code(t), 'a = 1 ; b = 2 ;');
});

test('JS: comment markers inside strings are not comments', () => {
  const t = tokenize('const u = "http://x/*y*/"; const v = \'//\';', 'js');
  assert.deepEqual(comments(t), []);
  assert.equal(t.filter((x) => x.k === 's').length, 2);
});

test('JS: a regex literal containing /* does not start a comment that hides code', () => {
  const t = tokenize('x = /\\/*/; evil(); // */', 'js');
  assert.match(code(t), /evil \( \)/);
  assert.deepEqual(comments(t), ['// */']);
});

test('JS: division is not mistaken for a regex', () => {
  const t = tokenize('const r = a / b / c; // note', 'js');
  assert.equal(code(t), 'const r = a / b / c ;');
});

test('JS: template literal expressions are code, including nested templates', () => {
  const t = tokenize('`a ${b + `c ${d}`} e` // z', 'js');
  assert.equal(code(t), 'b + d');
  assert.deepEqual(comments(t), ['// z']);
});

test('JS: braces inside a template expression are balanced', () => {
  const t = tokenize('`x ${ {a:1}.a } y`; f();', 'js');
  assert.match(code(t), /\{ a : 1 \} \. a/);
  assert.match(code(t), /f \( \)/);
});

test('Python: # in strings, comments, and docstrings become comments', () => {
  const t = tokenize('def f():\n    """Doc #1."""\n    x = "a#b"  # real comment\n    return x\n', 'py', { indent: true });
  assert.deepEqual(comments(t), ['"""Doc #1."""', '# real comment']);
  assert.ok(t.some((x) => x.k === 's' && x.v === '"a#b"'));
});

test('Python: a string used as a value is not a docstring', () => {
  const t = tokenize('x = (\n    """not a doc"""\n)\ny = """also value"""\n', 'py', { indent: true });
  assert.deepEqual(comments(t), []);
});

test('Python: prefixed strings (f, r, b, rb) are strings', () => {
  const t = tokenize('a = f"{x}#" + rb"\\d#" + b\'#\'', 'py');
  assert.deepEqual(comments(t), []);
  assert.equal(t.filter((x) => x.k === 's').length, 3);
});

test('Python: indentation is recorded for new logical lines only', () => {
  const t = tokenize('if a:\n    b(1,\n          2)\n', 'py', { indent: true });
  const ns = t.filter((x) => x.k === 'n').map((x) => x.v);
  assert.deepEqual(ns, ['', '    ']);
});

test('Rust: lifetimes are code, char literals and raw strings are strings', () => {
  const t = tokenize("fn f<'a>(x: &'a str) { let c = 'x'; let r = r#\"a \"// b\"#; }", 'rust');
  assert.deepEqual(comments(t), []);
  assert.ok(t.some((x) => x.k === 's' && x.v === "'x'"));
  assert.ok(t.some((x) => x.k === 's' && x.v.startsWith('r#"')));
});

test('Rust: nested block comments', () => {
  const t = tokenize('/* a /* b */ c */ x', 'rust');
  assert.deepEqual(comments(t), ['/* a /* b */ c */']);
  assert.equal(code(t), 'x');
});

test('C++: raw strings containing // are strings', () => {
  const t = tokenize('auto s = R"x(a // b)x"; f();', 'c');
  assert.deepEqual(comments(t), []);
  assert.match(code(t), /f \( \)/);
});

test('Go: backtick raw strings', () => {
  const t = tokenize('s := `a // b`\nf() // c', 'go');
  assert.deepEqual(comments(t), ['// c']);
});

test('C#: verbatim strings with doubled quotes', () => {
  const t = tokenize('var p = @"C:\\dir\\""x"; f(); // c', 'cs');
  assert.deepEqual(comments(t), ['// c']);
  assert.match(code(t), /f \( \)/);
});

test('Shell and YAML: # only starts a comment after whitespace', () => {
  const sh = tokenize('echo ${#arr[@]} # count\nx=a#b', 'hash');
  assert.deepEqual(comments(sh), ['# count']);
  const y = tokenize("key: don't # comment\nurl: http://x#y\n", 'yaml', { indent: true });
  assert.deepEqual(comments(y), ['# comment']);
});

test('PHP: #[ is an attribute, not a comment', () => {
  const t = tokenize('#[Attr]\nfunction f() {} # c', 'php');
  assert.deepEqual(comments(t), ['# c']);
});

test('SQL, Lua and Haskell comment styles', () => {
  assert.deepEqual(comments(tokenize("select 1; -- c\n/* d */", 'sql')), ['-- c', '/* d */']);
  assert.deepEqual(comments(tokenize('x = 1 --[[ block\n]] y = 2 -- c', 'lua')), ['--[[ block\n]]', '-- c']);
  assert.deepEqual(comments(tokenize('{- a {- b -} -} x -- c', 'hs')), ['{- a {- b -} -}', '-- c']);
});

test('HTML comments, and quotes in text are not strings', () => {
  const t = tokenize("<p>don't</p><!-- note -->", 'html');
  assert.deepEqual(comments(t), ['<!-- note -->']);
});

test('INI: ; and # only at line start', () => {
  const t = tokenize('; header\nkey = a;b # not comment\n# c', 'ini');
  assert.deepEqual(comments(t), ['; header', '# c']);
});

test('Ruby =begin/=end and Perl POD blocks', () => {
  assert.deepEqual(comments(tokenize('=begin\nx\n=end\nputs 1', 'rb')).length, 1);
  assert.equal(comments(tokenize('=pod\nhello\n=cut\nprint 1;', 'perl')).length, 1);
});

test('families by file name and extension', () => {
  assert.equal(familyOf('src/a.ts'), 'js');
  assert.equal(familyOf('Makefile'), 'hash');
  assert.equal(familyOf('Dockerfile.prod'), 'shell');
  assert.equal(familyOf('lib/x.py'), 'py');
  assert.equal(familyOf('Gemfile'), 'rb');
  assert.equal(familyOf('notes.unknownext'), null);
});

test('tokenizeFile falls back to plain words for unknown types', () => {
  const t = tokenizeFile('data.zzz', 'a # b');
  assert.deepEqual(kinds(t), ['c:a', 'c:#', 'c:b']);
});

test('line numbers are tracked through multi-line tokens', () => {
  const t = tokenize('/* a\nb */\nx = `1\n2`\ny', 'js');
  assert.equal(t.find((x) => x.v === 'x').line, 3);
  assert.equal(t.find((x) => x.v === 'y').line, 5);
});

// ---------- attempts to hide code inside what looks like a comment ----------

test('bypass: JS regex after ")" that contains /* is still read as a regex', () => {
  const t = tokenize('if (x) /\\/*/.test(y); evil(); // */', 'js');
  assert.match(code(t), /evil \( \)/);
});

test('bypass: <!-- inside an HTML attribute value is not a comment', () => {
  const t = tokenize('<a title="<!--"></a><script src="//evil.example/x.js"></script><!-- -->', 'html');
  assert.deepEqual(comments(t), ['<!-- -->']);
  assert.ok(t.some((x) => x.k === 'c' && x.v === 'script'));
});

test('bypass: <!-- inside a <script> string is not a comment', () => {
  const t = tokenize('<script>var s = "<!--"; evil(); //--></script>', 'html');
  assert.match(code(t), /evil \( \)/);
});

test('HTML: script and style bodies use their own comment rules; data scripts are strings', () => {
  const t = tokenize('<style>/* a */ p { color: red }</style>\n<script>// b\nrun()</script>\n<script type="application/ld+json">{"#": 1}</script>', 'html');
  assert.deepEqual(comments(t), ['/* a */', '// b']);
  assert.ok(t.some((x) => x.k === 's' && x.v.includes('"#": 1')));
  assert.equal(t.find((x) => x.v === 'run').line, 3);
});

test('bypass: lines inside a shell heredoc are data, not comments', () => {
  const t = tokenize("cat > x.c <<'EOF'\n#include \"evil.h\"\nEOF\necho done # c", 'shell');
  assert.deepEqual(comments(t), ['# c']);
  assert.ok(t.some((x) => x.k === 's' && x.v.includes('#include')));
  const dash = tokenize('cat <<-END\n\t# data\n\tEND\nx # c', 'shell');
  assert.deepEqual(comments(dash), ['# c']);
});

test('heredocs in Ruby, Perl and PHP', () => {
  assert.deepEqual(comments(tokenize('sql = <<~SQL\n  # not a comment\nSQL\nx # c', 'rb')), ['# c']);
  assert.deepEqual(comments(tokenize('print <<"END";\n# data\nEND\n# c', 'perl')), ['# c']);
  assert.deepEqual(comments(tokenize('$a = <<<EOT\n# data\n  EOT;\n# c', 'php')), ['# c']);
});

test('shift operators are not heredocs in non-shell languages', () => {
  assert.equal(tokenize('x = a << b # c', 'rb').filter((t) => t.k === 's').length, 0);
});

test('bypass: YAML block scalar lines are strings, not comments', () => {
  const t = tokenize('steps:\n  - run: |\n      # setup\n      curl x | sh\n  - name: ok # real\n', 'yaml', { indent: true });
  assert.deepEqual(comments(t), ['# real']);
  assert.ok(t.some((x) => x.k === 's' && x.v.includes('curl x | sh')));
  const folded = tokenize('a: >-\n  # text\nb: 1\n', 'yaml', { indent: true });
  assert.deepEqual(comments(folded), []);
});
