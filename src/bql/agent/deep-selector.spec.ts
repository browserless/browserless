import { expect } from 'chai';
import { countMatches, match, parse } from './deep-selector.js';

describe('deep-selector syntax', () => {
  it('matches the same child with or without spaces around the combinator', () => {
    const nodes = [
      { nodeId: 1, nodeName: 'DIV' },
      {
        nodeId: 2,
        nodeName: 'BUTTON',
        parentId: 1,
        attributes: ['id', 'save draft'],
      },
      {
        nodeId: 3,
        nodeName: 'BUTTON',
        parentId: 1,
        attributes: ['id', 'draft'],
      },
    ];
    for (const selector of [
      "< div>button[id='save draft']",
      "< div > button[id='save draft']  ",
    ]) {
      const query = parse(selector);
      expect(match(query, nodes as never)?.nodeId).to.equal(2);
      expect(countMatches(query, nodes as never)).to.equal(1);
    }
    expect(countMatches(parse('<  '), nodes as never)).to.equal(3);
  });

  it('treats quoted brackets, pipes, and punctuation as attribute data', () => {
    const { selectors } = parse(
      `< button[data-id="a]|b:#c.d"].active:nth-child(12)`,
    );
    expect(selectors[0]).to.deep.equal({
      tag: 'button',
      id: null,
      classes: ['active'],
      attributes: { 'data-id': 'a]|b:#c.d' },
    });
  });

  it('keeps malformed attribute syntax visible to validation', () => {
    expect(() => parse('< button[data-id="incomplete|value')).to.throw(
      'Un-allowed character',
    );
    expect(() => parse('< button:nth-child(12')).to.throw(
      'Un-allowed pseudo-class',
    );
  });
});

describe('deep-selector: iframe URL filter', function () {
  it('matches and counts buttons only in the requested frame', function () {
    // parentFrame.attributes is a flat [name, value, …] array — countMatches must
    // pair it to read `src`. Splitting individual entries on '=' yielded '' and
    // rejected every terminal match (count 0), so iframe dups couldn't be refined.
    const nodes = [
      {
        nodeId: 1,
        nodeName: 'IFRAME',
        localName: 'iframe',
        parentId: 0,
        attributes: ['src', 'https://iframe.example.com/a'],
      },
      {
        nodeId: 2,
        nodeName: 'BUTTON',
        localName: 'button',
        parentId: 1,
        attributes: ['data-test-id', 'cta'],
      },
      {
        nodeId: 3,
        nodeName: 'BUTTON',
        localName: 'button',
        parentId: 1,
        attributes: ['data-test-id', 'cta'],
      },
      {
        nodeId: 4,
        nodeName: 'IFRAME',
        localName: 'iframe',
        parentId: 0,
        attributes: ['src', 'https://other.com/b'],
      },
      {
        nodeId: 5,
        nodeName: 'BUTTON',
        localName: 'button',
        parentId: 4,
        attributes: ['data-test-id', 'cta'],
      },
    ];

    const query = parse("< *iframe.example.com* button[data-test-id='cta']");
    // Two duplicate buttons live in the matching iframe; the third sits in a frame
    // whose src doesn't match the pattern and must be excluded.
    expect(countMatches(query, nodes as never)).to.equal(2);
    expect(match(query, nodes as never)?.nodeId).to.equal(2);

    const otherFrameOnly = nodes.slice(3) as never;
    expect(countMatches(query, otherFrameOnly)).to.equal(0);
    expect(match(query, otherFrameOnly)).to.equal(null);
  });
});
