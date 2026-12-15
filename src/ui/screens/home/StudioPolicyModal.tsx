import { useState } from 'react';
import { APP_NAME_KO, APP_VERSION } from '../../../appMeta';
import { LineIcon } from '../../icons/LineIcon';
import { Card, Modal, ModalTabPanel, ModalTabs, ModalTabShell, type ModalTabOption } from '../../kit';
import css from './home.module.css';

export type PolicyTabId = 'privacy' | 'copyright' | 'curriculum';

interface Props {
  initialTab: PolicyTabId;
  onClose(): void;
}

const POLICY_TABS: readonly ModalTabOption<PolicyTabId>[] = [
  { value: 'privacy', label: '개인정보 처리 안내', id: 'policy-tab-privacy' },
  { value: 'copyright', label: '저작권 및 이용 범위', id: 'policy-tab-copyright' },
  { value: 'curriculum', label: '문항 교차검수 기준', id: 'policy-tab-curriculum' },
];

/**
 * 푸터 정책·권리 링크가 여는 3탭 안내 대화상자.
 */
export function StudioPolicyModal({ initialTab, onClose }: Props) {
  const [tab, setTab] = useState<PolicyTabId>(initialTab);

  return (
    <Modal
      titleId="studioPolicyTitle"
      title="교실 서비스 원칙 및 권리 안내"
      icon={<LineIcon name="status/ward" size={18} />}
      size="md"
      initialFocus="close"
      onClose={onClose}
    >
      <ModalTabShell>
        <ModalTabs<PolicyTabId>
          label="정책 항목"
          options={POLICY_TABS}
          value={tab}
          onChange={setTab}
          controls="policy-tabpanel"
        />
        <ModalTabPanel id="policy-tabpanel" labelledBy={`policy-tab-${tab}`} pad="md">
          {tab === 'privacy' && (
            <div className={css.policyStack}>
              <Card sunk pad="sm">
                <strong className={css.policyCardTitle}>수집하지 않는 정보</strong>
                <p className={css.policyBody}>
                  {APP_NAME_KO}는 회원 가입, 로그인, 이름·학교·이메일 입력을 받지 않으며 광고 SDK나
                  방문자 추적 쿠키를 사용하지 않습니다.
                </p>
              </Card>
              <Card pad="sm">
                <strong className={css.policyCardTitle}>브라우저 내부 저장과 랭킹 등록</strong>
                <p className={css.policyBody}>
                  화면 테마, 음량, 오답 노트 복습 기록은 사용 중인 브라우저 내부 저장소에 보관됩니다. 오답 노트와
                  지난 판 기록은 설정의 기록 관리에서 비울 수 있고, 나머지는 브라우저의 사이트 데이터 삭제로 지울 수
                  있습니다. 정규 학습을 1웨이브 이상 진행하고 끝내면 닉네임·학년·난이도·점수가 공개 순위에 등록되며,
                  서버 기록은 1년이 지나면 자동으로 지워집니다.
                </p>
              </Card>
              <Card pad="sm">
                <strong className={css.policyCardTitle}>개인정보 처리방침 전문과 삭제 요청</strong>
                <p className={css.policyBody}>
                  처리 항목, 보유 기간, 만 14세 미만 학생의 보호자 동의, 열람·삭제 요청 방법은{' '}
                  <a href={`${import.meta.env.BASE_URL}privacy/`}>개인정보 처리방침</a>에 모두 적었습니다. 기록 삭제
                  요청과 문의는 개인정보 보호책임자 이메일(dhrcjswh29@gmail.com)로 보내 주세요.
                </p>
              </Card>
            </div>
          )}

          {tab === 'copyright' && (
            <div className={css.policyStack}>
              <Card sunk pad="sm">
                <strong className={css.policyCardTitle}>저작권 표기 (Copyright © 2026 초등교사 찰떡쌤)</strong>
                <p className={css.policyBody}>
                  {`${APP_NAME_KO} v${APP_VERSION}의 프로그램 코드, UI 설계, 난이도 설계 및 시각 리소스에 대한 권리는 원작자인 초등교사 찰떡쌤에게 있습니다.`}
                </p>
              </Card>
              <Card pad="sm">
                <strong className={css.policyCardTitle}>교실·가정 비상업적 이용 허용 범위</strong>
                <p className={css.policyBody}>
                  전국 초등학교 교실 수업, 방과 후 학습, 가정 내 자율 학습 목적의 웹 접속과 교실 QR 공유는
                  별도 허가 없이 자유롭게 이용할 수 있습니다. 상업적 재배포, 무단 복제 및 사설 서버 재게시는
                  금지됩니다.
                </p>
              </Card>
            </div>
          )}

          {tab === 'curriculum' && (
            <div className={css.policyStack}>
              <Card sunk pad="sm">
                <strong className={css.policyCardTitle}>3~6학년 5,547+ 어휘 교차검수 기준</strong>
                <p className={css.policyBody}>
                  모든 출제 문항은 2022 개정 초등 국어 교육과정과 표준국어대사전 뜻풀이·품사·예문을 대조해
                  학년에 맞는 난도와 정확한 예문만을 승인해 반영했습니다.
                </p>
              </Card>
              <Card pad="sm">
                <strong className={css.policyCardTitle}>오류 제보 및 문항 정정 정책</strong>
                <p className={css.policyBody}>
                  모호한 선지나 어색한 예문이 발견되면 검수 기준에 따라 즉시 문항을 보완·철회하며,
                  이전 버전의 기록과 학습 흐름을 해치지 않도록 안전하게 갱신합니다.
                </p>
              </Card>
            </div>
          )}
        </ModalTabPanel>
      </ModalTabShell>
    </Modal>
  );
}
