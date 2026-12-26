// Snippets.add annotates each definition. Give every test fresh attributes.
const examples = {
  t1: {
    name: "without tab stops",
    body: "this is a test",
  },
  t1a: {
    name: "with only an end tab stop",
    body: "something $0 strange",
  },
  tt1: {
    name: "overlapping prefix",
    body: "this is another test",
  },
  "@unique": {
    name: "special chars",
    body: "@unique see",
  },
  t2: {
    name: "tab stops",
    body: "go here next:($2) and finally go here:($0)\ngo here first:($1)\n",
  },
  t3: {
    name: "indented second line",
    body: "line 1\n\tline 2$1\n$2",
  },
  t4: {
    name: "multiline with indented placeholder tabstop",
    body: "line ${1:1}\n  ${2:body...}",
  },
  t4b: {
    name: "multiline starting with tabstop",
    body: "$1 = line 1 {\n  line 2\n}",
  },
  t5: {
    name: "nested tab stops",
    body: '${1:"${2:key}"}: ${3:value}',
  },
  t6: {
    name: "caused problems with undo",
    body: "first line$1\n${2:placeholder ending second line}",
  },
  t6b: {
    name: "tab stops at beginning and then end of snippet",
    body: "$1expanded$0",
  },
  t6c: {
    name: "tab stops at end and then beginning of snippet",
    body: "$0expanded$1",
  },
  t7: {
    name: "contains empty lines",
    body: "first line $1\n\n\nfourth line after blanks $2",
  },
  t8: {
    name: "with/without placeholder",
    body: "with placeholder ${1:test}\nwithout placeholder ${2}",
  },
  t9: {
    name: "multi-caret",
    body: "with placeholder ${1:test}\nwithout placeholder $1",
  },
  t9b: {
    name: "multi-caret-multi-tabstop",
    body: "with placeholder ${1:test}\nwithout placeholder $1\nsecond tabstop $2\nthird tabstop $3",
  },
  t10: {
    name: "large indices",
    body: "hello${10} ${11:large} indices${1}",
  },
  bad1: {
    name: "no body",
  },
  bad2: {
    name: "number body",
    body: 100,
  },
  t11: {
    name: "many tabstops",
    body: "$0one${1} ${2:two} three${3}",
  },
  t12: {
    name: "simple transform",
    body: "[${1:b}][/${1/[ ]+.*$//}]",
  },
  t13: {
    name: "transform with non-transforming mirrors",
    body: "${1:placeholder}\n${1/(.)/\\u$1/g}\n$1",
  },
  t14: {
    name: "multiple tab stops, some with transforms and some without",
    body: "${1:placeholder} ${1/(.)/\\u$1/g} $1 ${2:ANOTHER} ${2/^(.*)$/\\L$1/} $2",
  },
  t15: {
    name: "has a transformed tab stop without a corresponding ordinary tab stop",
    body: "${1/(.)/\\u$1/g} & $2",
  },
  t16: {
    name: "has a transformed tab stop that occurs before the corresponding ordinary tab stop",
    body: "& ${1/(.)/\\u$1/g} & ${1:q}",
  },
  t17: {
    name: "has a placeholder that mirrors another tab stop's content",
    body: "$4console.${3:log}('${2:uh $1}', $1);$0",
  },
  t18: {
    name: "has a transformed tab stop such that it is possible to move the cursor between the ordinary tab stop and its transformed version without an intermediate step",
    body: "// $1\n// ${1/./=/g}",
  },
  t19: {
    name: "has two tab stops adjacent to one another",
    body: "${2:bar}${3:baz}",
  },
  t20: {
    name: "has several adjacent tab stops, one of which has a placeholder with reference to another tab stop at its edge",
    body: "${1:foo}${2:bar}${3:baz $1}$4",
  },
  bannerWrong: {
    name: "banner without global flag",
    body: "// $1\n// ${1/./=/}",
  },
  bannerCorrect: {
    name: "banner with globalFlag",
    body: "// $1\n// ${1/./=/g}",
  },
  t_simple_upcase: {
    name: "transform with simple flag on replacement (upcase)",
    body: "$1 ${1/(.*)/${1:/upcase}/}",
  },
  t_simple_downcase: {
    name: "transform with simple flag on replacement (downcase)",
    body: "$1 ${1/(.*)/${1:/downcase}/}",
  },
  t_simple_capitalize: {
    name: "transform with simple flag on replacement (capitalize)",
    body: "$1 ${1/(.*)/${1:/capitalize}/}",
  },
  t_simple_camelcase: {
    name: "transform with simple flag on replacement (camelcase)",
    body: "$1 ${1/(.*)/${1:/camelcase}/}",
  },
  t_simple_pascalcase: {
    name: "transform with simple flag on replacement (pascalcase)",
    body: "$1 ${1/(.*)/${1:/pascalcase}/}",
  },
  t_simple_snakecase: {
    name: "transform with simple flag on replacement (snakecase)",
    body: "$1 ${1/(.*)/${1:/snakecase}/}",
  },
  t_simple_kebabcase: {
    name: "transform with simple flag on replacement (kebabcase)",
    body: "$1 ${1/(.*)/${1:/kebabcase}/}",
  },
  v_simple_upcase: {
    name: "variable reference with simple flag on replacement (upcase)",
    body: "$CLIPBOARD ${CLIPBOARD/(\\S*)(.*)/${1}${2:/upcase}/}$0",
  },
  v_simple_pascalcase: {
    name: "variable reference with simple flag on replacement (pascal)",
    body: "$CLIPBOARD ${CLIPBOARD/(\\S*)(.*)/${1} ${2:/pascalcase}/}$0",
  },
  v_simple_snakecase: {
    name: "variable reference with simple flag on replacement (snakecase)",
    body: "$CLIPBOARD ${CLIPBOARD/(\\S*)(.*)/${1} ${2:/snakecase}/}$0",
  },
  ifelse1: {
    name: "TM iftext but no elsetext",
    body: "$1 ${1/(wat)/(?1:hey:)/}",
  },
  ifelse2: {
    name: "TM elsetext but no iftext",
    body: "$1 ${1/(?:(wat)|^.*$)$/(?1::hey)/}",
  },
  ifelse3: {
    name: "TM both iftext and elsetext",
    body: "$1 ${1/^\\w+\\s(?:(wat)|\\w*?)$/(?1:Y:N)/}",
  },
  vsifelse1: {
    name: "VS iftext but no elsetext",
    body: "$1 ${1/(?:(wat)|^.*?$)/${1:+WAT}/}",
  },
  vsifelse2: {
    name: "VS elsetext but no iftext",
    body: "$1 ${1/(?:(wat)|^.*?$)/${1:-nah}/}",
  },
  vsifelse2a: {
    name: "VS elsetext but no iftext (alt)",
    body: "$1 ${1/(?:(wat)|^.*?$)/${1:nah}/}",
  },
  vsifelse3: {
    name: "VS both iftext and elsetext",
    body: "$1 ${1/(?:(wat)|^.*?$)/${1:?WAT:nah}/}",
  },
  choice: {
    name: "choice syntax",
    body: "${1|one, two, three|}",
  },
};

module.exports = function addExamples(snippets, source, prefixes) {
  const definitions = {};
  for (const prefix of prefixes) {
    const { name, body } = examples[prefix];
    definitions[name] = body === undefined ? { prefix } : { prefix, body };
  }
  snippets.add(source, { ".source.js": definitions });
};
