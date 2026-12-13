import test from 'node:test';
import assert from 'node:assert/strict';
import {
  inferVisualizerFromText,
  parseNangCommand,
  slugifyProgramName,
} from './nangCommands.ts';

test('parseNangCommand recognizes program list commands', () => {
  assert.equal(
    parseNangCommand('Hey Nang, show me a full list of programs that are installed').type,
    'list_programs',
  );
  assert.equal(parseNangCommand('list all installed programs').type, 'list_programs');
});

test('parseNangCommand recognizes create program commands with optional name', () => {
  const unnamed = parseNangCommand('Hey Nang, create a new program for you to save');
  assert.equal(unnamed.type, 'create_program');

  const named = parseNangCommand('Hey Nang, create a new program called Morning Coach');
  assert.equal(named.type, 'create_program');
  if (named.type === 'create_program') {
    assert.equal(named.suggestedName, 'Morning Coach');
  }
});

test('parseNangCommand recognizes use, delete, pin, remember, and chat', () => {
  const useCmd = parseNangCommand('Hey Nang, use the Morning Coach program.');
  assert.deepEqual(useCmd, {
    type: 'use_program',
    targetName: 'Morning Coach',
    raw: 'Hey Nang, use the Morning Coach program.',
  });

  const delCmd = parseNangCommand('Hey Nang, delete Morning Coach');
  assert.deepEqual(delCmd, {
    type: 'delete_program',
    targetName: 'Morning Coach',
    raw: 'Hey Nang, delete Morning Coach',
  });

  assert.equal(parseNangCommand('Hey Nang, pin this').type, 'pin_last');

  const remCmd = parseNangCommand('Hey Nang, remember that I drink oat milk');
  assert.deepEqual(remCmd, {
    type: 'remember',
    memoryText: 'I drink oat milk',
    raw: 'Hey Nang, remember that I drink oat milk',
  });

  assert.equal(parseNangCommand('How is my afternoon looking?').type, 'chat');
});

test('slugifyProgramName produces firestore-safe lowercase slugs', () => {
  assert.equal(slugifyProgramName('Morning Focus Coach!'), 'morning-focus-coach');
  assert.match(slugifyProgramName('!!!'), /^[a-z0-9_-]+$/);
});

test('inferVisualizerFromText selects matching themes', () => {
  assert.equal(inferVisualizerFromText('Let us talk about stars and galaxies').theme, 'cosmic');
  assert.equal(inferVisualizerFromText('Walk through the forest rain').theme, 'botanical');
  assert.equal(inferVisualizerFromText('Debug this API server code').theme, 'lattice');
  assert.equal(inferVisualizerFromText('Hello friend').theme, 'lotus');
  assert.equal(inferVisualizerFromText('What is on my schedule?').theme, 'beacon');
});
