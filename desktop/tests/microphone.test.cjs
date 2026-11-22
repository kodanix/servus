const { test } = require("node:test");
const assert = require("node:assert/strict");
const { microphoneRequest } = require("../src/paths.cjs");

test("dictation permission accepts only audio from the trusted Servus frame", () => {
  const contents = {};
  const check = (details, origin = "servus://app/", actual = contents, permission = "media") =>
    microphoneRequest(permission, actual, contents, origin, details);
  assert.equal(check({mediaTypes:["audio"],isMainFrame:true}), true);
  assert.equal(check({mediaType:"audio"}), true);
  for (const details of [{mediaTypes:["video"]},{mediaTypes:["audio","video"]},{mediaTypes:[]},{},{mediaTypes:["audio"],isMainFrame:false}])
    assert.equal(check(details), false);
  assert.equal(check({mediaType:"audio"}, "https://example.org"), false);
  assert.equal(check({mediaType:"audio"}, "servus://app/", {}), false);
  assert.equal(check({mediaType:"audio"}, "servus://app/", contents, "display-capture"), false);
});
