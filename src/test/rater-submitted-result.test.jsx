import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import SurveyApp from '../survey/SurveyApp';
import { ConfirmProvider } from '../survey/components/ConfirmDialog';

const { createSubmission } = vi.hoisted(() => ({ createSubmission: vi.fn() }));
vi.mock('../survey/api/client', () => ({
  api: {
    createSubmission,
    myGroups: async () => [], assessments: async () => [],
    mySubmissions: async () => [],
    learningResources: async () => [],
    myReadingList: async () => [],
    addToReadingList: async () => ({}),
    trackArticleClick: async () => {},
    myGoals: async () => [],
  },
}));

beforeEach(() => {
  localStorage.clear();
  createSubmission.mockReset();
  createSubmission.mockResolvedValue({ id: 's1' });
});

function renderSurvey(props) {
  return render(
    <MemoryRouter>
      <ConfirmProvider>
        <SurveyApp assessmentId="leadership-compass" user={{ id: 'u1', name: '測試' }} {...props} />
      </ConfirmProvider>
    </MemoryRouter>,
  );
}

function fillAndSubmit() {
  for (let i = 0; i < 8; i += 1) {
    document.querySelectorAll('fieldset[data-question-id]').forEach((fs) => {
      fireEvent.click(fs.querySelectorAll('input[type="radio"]')[3]);
    });
    if (i < 7) fireEvent.click(screen.getByRole('button', { name: /下一段/ }));
  }
  fireEvent.click(screen.getByRole('button', { name: /送出評測/ }));
}

describe('他評送出後的結果頁', () => {
  it('標明剛評的是誰，只顯示「已送出」，不出現分數與「你的風格／落點」', async () => {
    renderSurvey({ raterType: 'peer', rateeId: 'r1', rateeName: '王主管' });
    fillAndSubmit();
    expect(await screen.findByText('已送出，謝謝你的回饋')).toBeInTheDocument();
    expect(screen.getByTestId('rated-who')).toHaveTextContent('你剛評的是「王主管」（同儕）');
    expect(screen.queryByText(/你的風格|你的落點/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /返回 360° 評測/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /查看完整分析/ })).not.toBeInTheDocument();
    // 資料照樣完整送出（rateeId、raterType 沒被改動）。
    await waitFor(() => expect(createSubmission).toHaveBeenCalledTimes(1));
    const payload = createSubmission.mock.calls[0][0];
    expect(payload.raterType).toBe('peer');
    expect(payload.rateeId).toBe('r1');
  });

  it('自評送出後仍是完整結果頁（不受影響）', async () => {
    renderSurvey();
    fillAndSubmit();
    expect(await screen.findByRole('button', { name: /查看完整分析/ })).toBeInTheDocument();
    expect(screen.queryByText('已送出，謝謝你的回饋')).not.toBeInTheDocument();
  });
});
