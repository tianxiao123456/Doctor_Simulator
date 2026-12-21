const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const gameState = {settings:{plainLabGuide:'auto'}, difficulty:'easy'};
const context = vm.createContext({gameState});
vm.runInContext(fs.readFileSync(path.join(root,'presentation.js'),'utf8'), context);
const render = (result, id = 'ctn') => context.renderLabResult({result,id});
for (const difficulty of ['easy','normal','hard','hell']) {
    gameState.difficulty = difficulty;
    for (const mode of ['auto','on','off']) {
        gameState.settings.plainLabGuide = mode;
        const enabled = mode === 'on' || mode === 'auto' && ['easy','normal'].includes(difficulty);
        assert.equal(render('86→231').includes('心肌受损'),enabled);
    }
}
gameState.settings.plainLabGuide = 'on';
for (const text of ['↑','↓','高于参考上限','动态上升','(+)','（++）','阳性','ST 段压低','86→231','占位','积液','狭窄']) {
    assert.match(render(text), /lab-abnormal-text/, text);
}
for (const text of ['正常范围','未见明显异常','阴性']) {
    assert.match(render(text), /is-normal/);
    assert.doesNotMatch(render(text), /lab-abnormal-text/);
}
for (const text of ['未见明显出血或占位','无明显狭窄','未见持续性 ST 段抬高','未升高','230→100']) {
    assert.doesNotMatch(render(text), /lab-abnormal-text/);
}
assert.doesNotMatch(render('【游戏模拟检查·未实施或未出值】本项不适用，不能视为阴性'), /is-normal/);
assert.match(render('危急值'), /is-critical/);
assert.doesNotMatch(render('血红蛋白正常，白细胞升高','cbc'), /is-normal/);
assert.doesNotMatch(render('<img src=x>↑'), /<img/);
let cases = 0, reports = 0, departments = 0;
for (const dept of fs.readdirSync(path.join(root,'database'))) {
    const dir = path.join(root,'database',dept);
    if (!fs.existsSync(path.join(dir,'cases.json'))) continue;
    departments++;
    const data = require(path.join(dir,'cases.json'));
    const {resultsByCase,checks} = require(path.join(dir,'exams.json'));
    const names = new Map(checks.map(e => [e.id,e.displayName]));
    for (const c of data) {
        cases++;
        const results = new Map(Object.entries(resultsByCase?.[c.id] || {}));
        for (const exam of c.exams) results.set(exam.id,exam.result);
        for (const [id,result] of results) {
            const html = context.renderLabResult({id,result,displayName:names.get(id)});
            if (result !== '检查结果已回报（示例）') assert.match(html, /lab-plain-note/);
            reports++;
        }
    }
}
assert.deepEqual([departments,cases],[16,1082]);
console.log('Lab guide OK:', departments,'departments,', cases,'cases,',reports,'reports');
