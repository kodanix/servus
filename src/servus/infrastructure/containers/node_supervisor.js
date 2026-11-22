/* Trusted container entry point; never evaluated by the Servus host. */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const LIMIT = 128 * 1024;
const SKIP = new Set(['.servus', '.packages', 'node_modules']);

function stopTasks() {
  for (const name of fs.readdirSync('/proc')) {
    if (!/^\d+$/.test(name)) continue;
    try { if (/^Uid:\s+1000\s/m.test(fs.readFileSync('/proc/'+name+'/status','utf8'))) process.kill(Number(name), 'SIGKILL'); }
    catch (e) { if (!['ENOENT', 'ESRCH'].includes(e.code)) throw e; }
  }
}

function verifyStopped() {
  for(const name of fs.readdirSync('/proc')) {
    if(!/^\d+$/.test(name))continue;
    try {
      const status=fs.readFileSync('/proc/'+name+'/status','utf8');
      if(/^Uid:\s+1000\s/m.test(status)&&!/^State:\s+Z\s/m.test(status))throw Error('Task processes did not stop; snapshot was not collected');
    }catch(e){if(e.code!=='ENOENT')throw e;}
  }
}

function run(argv, seconds) {
  return new Promise((resolve, reject) => {
    const child = cp.spawn(argv[0], argv.slice(1), {
      cwd:'/workspace', uid:1000, gid:1000, detached:true, stdio:['ignore','pipe','pipe'],
      env:{PATH:'/usr/local/bin:/usr/bin:/bin', HOME:'/workspace', TMPDIR:'/tmp',
        npm_config_cache:'/workspace/.servus/npm-cache', npm_config_offline:'true', npm_config_audit:'false', npm_config_fund:'false'}
    });
    let output = Buffer.alloc(0), timed = false, limited = false;
    function stop() { try { process.kill(-child.pid, 'SIGKILL'); } catch (_) {} stopTasks(); }
    const timer = setTimeout(() => { timed = true; stop(); }, seconds*1000);
    function read(chunk) {
      const room = Math.max(0, LIMIT-output.length);
      output=Buffer.concat([output,chunk.subarray(0,room)]);
      if(chunk.length>room) {limited=true;stop();}
    }
    child.stdout.on('data',read); child.stderr.on('data',read);
    child.on('error',e=>{clearTimeout(timer);stopTasks();reject(e);});
    child.on('exit',()=>{stopTasks();});
    child.on('close',(code,signal)=>{clearTimeout(timer);stopTasks();resolve({exit_code:code===null?-1:code,stdout:output.toString('utf8'),timed_out:timed,output_limited:limited});});
  });
}

function safeName(name) {
  if(typeof name!=='string'||name.startsWith('/')||name.includes('\\')||name.includes('\0')||name.split('/').some(p=>['','.','..'].includes(p))) throw Error('Invalid file path');
  return '/workspace/'+name;
}

function collect() {
  let total=0, files=[];
  function walk(folder) {
    for(const name of fs.readdirSync(folder)) {
      if(folder==='/workspace'&&SKIP.has(name)) continue;
      const file=path.join(folder,name), info=fs.lstatSync(file);
      if(info.isSymbolicLink()) throw Error('Linked files cannot be collected');
      if(info.isDirectory()) {walk(file);continue;}
      if(!info.isFile()||info.nlink!==1||info.size>8*1024*1024) throw Error('Only regular, nonlinked files below 8 MiB can be collected');
      total+=info.size;
      if(total>32*1024*1024||files.length>=500) throw Error('Workspace snapshot exceeded its limit');
      files.push({path:path.relative('/workspace',file),content:fs.readFileSync(file).toString('base64')});
    }
  }
  walk('/workspace');return files;
}

function mcpExchange(request,seconds) {
  return new Promise((resolve,reject)=>{
    const child=cp.spawn(request.argv[0],request.argv.slice(1),{cwd:'/workspace',uid:1000,gid:1000,detached:true,stdio:['pipe','pipe','ignore'],env:{PATH:'/usr/local/bin:/usr/bin:/bin',HOME:'/workspace'}});
    let buffer='',count=0,finished=false;
    const finish=(error,result)=>{if(finished)return;finished=true;clearTimeout(timer);stopTasks();if(error)reject(error);else resolve({exit_code:0,stdout:'',mcp_result:result,timed_out:false,output_limited:false});};
    const timer=setTimeout(()=>finish(Error('MCP server timed out')),seconds*1000);
    const send=value=>child.stdin.write(JSON.stringify(value)+'\n');
    child.on('error',e=>finish(e));child.on('exit',()=>{if(!finished)finish(Error('MCP server closed'));});
    child.stdout.on('data',chunk=>{
      buffer+=chunk.toString('utf8');
      if(Buffer.byteLength(buffer)>512*1024){finish(Error('MCP response exceeded 512 KiB'));return;}
      let split;
      while((split=buffer.indexOf('\n'))>=0&&!finished){
        const line=buffer.slice(0,split);buffer=buffer.slice(split+1);
        try{
          if(++count>256)throw Error('Too many MCP frames');
          const value=JSON.parse(line);if(value.jsonrpc!=='2.0')throw Error('Invalid MCP frame');
          if(value.method&&value.id!==undefined){send({jsonrpc:'2.0',id:value.id,error:{code:-32601,message:'Client capability unavailable'}});continue;}
          if(value.error)throw Error('MCP server returned an error');
          if(value.id===1){send({jsonrpc:'2.0',method:'notifications/initialized'});send({jsonrpc:'2.0',id:2,method:request.tool?'tools/call':'tools/list',params:request.tool?{name:request.tool,arguments:request.arguments||{}}:{}});}
          if(value.id===2)finish(null,value.result);
        }catch(e){finish(e);}
      }
    });
    send({jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2025-03-26',capabilities:{},clientInfo:{name:'servus-sandbox',version:'1'}}});
  });
}

async function main() {
  const payload=JSON.parse(fs.readFileSync(0,'utf8'));
  fs.chownSync('/workspace',1000,1000);
  for(const row of payload.files) {
    const name=safeName(row.path);fs.mkdirSync(path.dirname(name),{recursive:true});
    fs.writeFileSync(name,Buffer.from(row.content,'base64'),{flag:'wx'});
  }
  function own(folder) {fs.chownSync(folder,1000,1000);for(const name of fs.readdirSync(folder)){const p=path.join(folder,name);if(fs.statSync(p).isDirectory())own(p);else fs.chownSync(p,1000,1000);}}
  own('/workspace');
  let install='';
  if(payload.dependencies?.length) {
    if(!fs.existsSync('/workspace/package-lock.json')||!fs.existsSync('/workspace/package.json')) throw Error('Node dependencies need package.json and a complete package-lock.json');
    fs.mkdirSync('/workspace/.servus/deps',{recursive:true});own('/workspace/.servus');
    for(const item of payload.dependencies) {
      if(!/^[A-Za-z0-9_.-]+\.tgz$/.test(item.filename)) throw Error('Only pinned npm archives are supported');
      const p='/workspace/.servus/deps/'+item.filename;fs.writeFileSync(p,Buffer.from(item.content,'base64'),{flag:'wx'});
      const cached=await run(['npm','cache','add',p,'--offline'],payload.timeout);install+=cached.stdout;
      if(cached.exit_code) return {...cached,phase:'dependencies',files:payload.files};
    }
    const setup=await run(['npm','ci','--offline','--no-audit','--no-fund'],payload.timeout);install+=setup.stdout;
    if(setup.exit_code) return {...setup,phase:'dependencies',files:payload.files};
  }
  const result=payload.mcp?await mcpExchange(payload.mcp,payload.timeout):await run(payload.argv,payload.timeout);
  for(let i=0;i<3;i++){stopTasks();await new Promise(r=>setTimeout(r,30));}
  verifyStopped();
  result.stdout=(install+result.stdout).slice(-LIMIT);result.files=collect();return result;
}
main().then(r=>process.stdout.write(JSON.stringify(r))).catch(e=>{process.stdout.write(JSON.stringify({supervisor_error:String(e.message).slice(0,500)}));process.exitCode=2;});
