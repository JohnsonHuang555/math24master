'use client';

import { useState } from 'react';
import { AddToHomeScreenPrompt } from '@/components/add-to-home-screen-prompt';
import { AchievementModal } from '@/components/modals/achievement-modal';
import { RuleModal } from '@/components/modals/rule-modal';
import { StatsModal } from '@/components/modals/stats-modal';
import { PwaUpdateNotice } from '@/components/pwa-update-notice';
import Footer from './footer';
import HeroSection from './hero-section';
import MoreModesSection from './more-modes-section';
import StepsSection from './steps-section';

const Homepage = () => {
  const [isOpenRuleModal, setIsOpenRuleModal] = useState(false);
  const [isOpenStatsModal, setIsOpenStatsModal] = useState(false);
  const [isOpenAchievementModal, setIsOpenAchievementModal] = useState(false);
  const [isOpenInstallPrompt, setIsOpenInstallPrompt] = useState(false);
  const isAnyModalOpen =
    isOpenRuleModal || isOpenStatsModal || isOpenAchievementModal;

  return (
    <>
      <AddToHomeScreenPrompt
        isBlocked={isAnyModalOpen}
        onOpenChange={setIsOpenInstallPrompt}
      />
      {/* 有新版 SW 在等待時的小提示；任何 modal（含加到主畫面）開著時不顯示 */}
      <PwaUpdateNotice isBlocked={isAnyModalOpen || isOpenInstallPrompt} />
      <RuleModal isOpen={isOpenRuleModal} onOpenChange={setIsOpenRuleModal} />
      <AchievementModal
        isOpen={isOpenAchievementModal}
        onClose={() => setIsOpenAchievementModal(false)}
      />
      <StatsModal
        isOpen={isOpenStatsModal}
        onClose={() => setIsOpenStatsModal(false)}
        onOpenAchievements={() => {
          setIsOpenStatsModal(false);
          setIsOpenAchievementModal(true);
        }}
      />

      <div className="flex h-full w-full flex-col overflow-y-auto">
        {/* 新玩法公告（AnnouncementBanner）不放首頁，讓主視覺與快速試玩成為第一個內容 */}
        <HeroSection
          onOpenStatsModal={() => setIsOpenStatsModal(true)}
          onOpenAchievementModal={() => setIsOpenAchievementModal(true)}
        />
        <StepsSection />
        <MoreModesSection />
        <Footer />
      </div>
    </>
  );
};

export default Homepage;
