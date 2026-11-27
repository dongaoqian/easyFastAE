/* 用 src/core.js 把一份配置写成真实文件（部署脚本 + config + 运行/提交脚本）。
   用法: node tests/make_project.mjs '<json cfg>' [输出根目录]
   例:   node tests/make_project.mjs '{"project":"p","workDir":"/tmp/x",...}'
*/
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const SRC = path.join(ROOT, 'src');
const read = f => fs.readFileSync(path.join(SRC, f), 'utf8');

const T = {
  config: read('tpl-config.txt'), run: read('tpl-run.txt'),
  submit: read('tpl-submit.txt'), deploy: read('tpl-deploy.txt'), env: read('tpl-env.txt'),
  readlen: read('plot_read_lengths.py')
};
const core = new Function(read('core.js') + '\nreturn {AE_DEFAULTS, aeGenerate, aePaths};')();
const cfg = Object.assign({}, core.AE_DEFAULTS, JSON.parse(process.argv[2] || '{}'));
const g = core.aeGenerate(cfg, T);

if (process.argv[3]) {
  const dir = process.argv[3];
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'config.ini'), g.config);
  fs.writeFileSync(path.join(dir, 'run_alleleexpress.sh'), g.run);
  fs.writeFileSync(path.join(dir, 'submit.sh'), g.submit);
  fs.writeFileSync(path.join(dir, 'deploy_alleleexpress.sh'), g.deploy);
  fs.writeFileSync(path.join(dir, 'easyae_env.sh'), g.env);
  fs.writeFileSync(path.join(dir, 'plot_read_lengths.py'), T.readlen);
  console.log('written to ' + dir);
} else {
  const dir = g.paths.scriptDir;
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'plot_read_lengths.py'), T.readlen);
  fs.writeFileSync(path.join(dir, 'config.ini'), g.config);
  fs.writeFileSync(path.join(dir, 'run_alleleexpress.sh'), g.run);
  fs.writeFileSync(path.join(dir, 'submit.sh'), g.submit);
  fs.writeFileSync(path.join(dir, 'deploy_alleleexpress.sh'), g.deploy);
  fs.writeFileSync(path.join(dir, 'easyae_env.sh'), g.env);
  fs.writeFileSync(path.join(dir, 'plot_read_lengths.py'), T.readlen);
  console.log('written to ' + dir);
}

const errs = g.checks.filter(c => c.level === 'err');
if (errs.length) {
  console.error('配置有错误:');
  errs.forEach(e => console.error('  - ' + e.msg));
  process.exit(2);
}
